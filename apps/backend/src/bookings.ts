import type { DatabaseSync } from 'node:sqlite';
import { requireAvailableType } from './meeting-types.js';
import { OperationFailure } from './failures.js';
import { validateSlot } from './availability.js';
import { writerTransaction } from './transaction.js';
import * as bookings from './repositories/bookings.js';
import * as types from './repositories/meeting-types.js';

function invalid(field: string, message: string): never {
  throw new OperationFailure('invalid', 'VALIDATION_ERROR', 'Проверьте поля формы', [
    { field, message },
  ]);
}

function normalizeBooking(body: unknown) {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  function text(field: string, max: number) {
    const raw = input[field];
    if (typeof raw !== 'string') invalid(field, 'Введите текст');
    const value = raw.trim();
    if (!value || value.length > max) invalid(field, `От 1 до ${max} символов`);
    return value;
  }
  const meetingTypeId = input['meetingTypeId'];
  if (
    typeof meetingTypeId !== 'number' ||
    !Number.isSafeInteger(meetingTypeId) ||
    meetingTypeId < 1
  )
    invalid('meetingTypeId', 'Некорректный тип встречи');
  const startsAt = text('startsAt', 24);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(startsAt) ||
    !Number.isFinite(Date.parse(startsAt)) ||
    new Date(startsAt).toISOString() !== startsAt
  )
    invalid('startsAt', 'Нужен момент UTC с миллисекундами и Z');
  const requestId = text('requestId', 36).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))
    invalid('requestId', 'Нужен UUID v4');
  const guestName = text('guestName', 100);
  const guestEmail = text('guestEmail', 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail))
    invalid('guestEmail', 'Введите корректный email');
  const rawNote = input['note'];
  if (rawNote != null && typeof rawNote !== 'string') invalid('note', 'Введите текст');
  const note = typeof rawNote === 'string' ? rawNote.trim() : '';
  if (note.length > 2000) invalid('note', 'Не более 2000 символов');
  return {
    meetingTypeId,
    startsAt: Date.parse(startsAt),
    guestName,
    guestEmail,
    note: note || null,
    requestId,
  };
}

export function listBookings(db: DatabaseSync, now: Date) {
  return {
    serverNow: now.toISOString(),
    items: bookings.listUpcoming(db, now),
  };
}

export function readBooking(db: DatabaseSync, id: number, now: Date) {
  const booking = bookings.findById(db, id);
  if (!booking)
    throw new OperationFailure('not-found', 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
  return {
    serverNow: now.toISOString(),
    booking,
  };
}

// Cancellation and creation share the writer lock. Read the clock only after
// acquiring it: a stale page (or time spent waiting) cannot extend the deadline.
export function cancelBooking(db: DatabaseSync, id: number, clock: () => Date) {
  return writerTransaction(db, () => {
    const now = clock();
    const row = bookings.cancellationState(db, id);
    if (!row)
      throw new OperationFailure('not-found', 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
    if (row.status !== 'cancelled') {
      if (row.endsAt <= now.getTime())
        throw new OperationFailure('conflict', 'BOOKING_ALREADY_ENDED', 'Время встречи прошло');
      bookings.markCancelled(db, id);
    }
    return readBooking(db, id, now);
  });
}

// This synchronous boundary owns the whole short transaction; callers cannot
// interleave operations or observe success before COMMIT.
export function confirmBooking(db: DatabaseSync, body: unknown, clock: () => Date) {
  const input = normalizeBooking(body);
  function savedResult() {
    const saved = bookings.findAttempt(db, input.requestId);
    if (!saved) return undefined;
    for (const field of ['meetingTypeId', 'startsAt', 'guestName', 'guestEmail', 'note'] as const) {
      if (saved[field] !== input[field])
        throw new OperationFailure(
          'conflict',
          'REQUEST_ID_REUSED',
          'Идентификатор подтверждения уже использован с другими данными',
        );
    }
    return saved.id;
  }
  // Replays need no write lock and are not subject to today's schedule.
  const saved = savedResult();
  if (saved) return { created: false, result: readBooking(db, saved, clock()) };
  return writerTransaction(db, () => {
    const raced = savedResult();
    const now = clock();
    if (raced) {
      return { created: false, result: readBooking(db, raced, now) };
    }
    const type = requireAvailableType(types.findById(db, input.meetingTypeId), 'book');
    const endsAt = validateSlot(input.startsAt, type.durationMinutes, now);
    if (bookings.overlaps(db, input.startsAt, endsAt))
      throw new OperationFailure(
        'conflict',
        'SLOT_CONFLICT',
        'Это время уже занято. Выберите другой слот',
      );
    const id = bookings.insert(db, input, endsAt);
    const result = readBooking(db, id, now);
    return { created: true, result };
  });
}
