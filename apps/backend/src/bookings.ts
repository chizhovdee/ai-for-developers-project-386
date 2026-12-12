import type { DatabaseSync } from 'node:sqlite';
import { ApiFailure } from './meeting-types.js';
import { validateSlot } from './availability.js';

function invalid(field: string, message: string): never {
  throw new ApiFailure(400, 'VALIDATION_ERROR', 'Проверьте поля формы', [{ field, message }]);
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

export function positiveId(value: string) {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id))
    throw new ApiFailure(400, 'VALIDATION_ERROR', 'Некорректный id');
  return id;
}

const bookingSelection = `
    SELECT b.id, b.meetingTypeId, t.code AS meetingTypeCode, t.name AS meetingTypeName,
      t.durationMinutes, t.deleted AS meetingTypeDeleted, b.startsAt, b.endsAt,
      b.guestName, b.guestEmail, b.note, b.status
    FROM bookings b JOIN meeting_types t ON t.id = b.meetingTypeId`;

function bookingResponse(row: Record<string, unknown>) {
  return {
    ...row,
    meetingTypeDeleted: Boolean(row.meetingTypeDeleted),
    note: row.note || null,
    startsAt: new Date(Number(row.startsAt)).toISOString(),
    endsAt: new Date(Number(row.endsAt)).toISOString(),
  };
}

export function listBookings(db: DatabaseSync, now: Date) {
  return {
    serverNow: now.toISOString(),
    items: db
      .prepare(`${bookingSelection}
        WHERE b.status = 'confirmed' AND b.endsAt > ? ORDER BY b.startsAt, b.id`)
      .all(now.getTime())
      .map(bookingResponse),
  };
}

export function readBooking(db: DatabaseSync, id: number, now: Date) {
  const row = db.prepare(`${bookingSelection} WHERE b.id = ?`).get(id);
  if (!row) throw new ApiFailure(404, 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
  return {
    serverNow: now.toISOString(),
    booking: bookingResponse(row),
  };
}

// Cancellation and creation share the writer lock. Read the clock only after
// acquiring it: a stale page (or time spent waiting) cannot extend the deadline.
export function cancelBooking(db: DatabaseSync, id: number, clock: () => Date) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const now = clock();
    const row = db.prepare('SELECT status, endsAt FROM bookings WHERE id = ?').get(id);
    if (!row) throw new ApiFailure(404, 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
    if (row.status !== 'cancelled') {
      if (Number(row.endsAt) <= now.getTime())
        throw new ApiFailure(409, 'BOOKING_ALREADY_ENDED', 'Время встречи прошло');
      db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(id);
    }
    const cancelled = readBooking(db, id, now);
    db.exec('COMMIT');
    return cancelled;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

// This synchronous boundary owns the whole short transaction; callers cannot
// interleave operations or observe success before COMMIT.
export function confirmBooking(db: DatabaseSync, body: unknown, clock: () => Date) {
  const input = normalizeBooking(body);
  function savedResult() {
    const saved = db.prepare('SELECT * FROM bookings WHERE requestId = ?').get(input.requestId);
    if (!saved) return undefined;
    for (const field of ['meetingTypeId', 'startsAt', 'guestName', 'guestEmail', 'note'] as const) {
      if ((field === 'note' ? saved[field] || null : saved[field]) !== input[field])
        throw new ApiFailure(
          409,
          'REQUEST_ID_REUSED',
          'Идентификатор подтверждения уже использован с другими данными',
        );
    }
    return Number(saved.id);
  }
  // Replays need no write lock and are not subject to today's schedule.
  const saved = savedResult();
  if (saved) return { status: 200, result: readBooking(db, saved, clock()) };
  db.exec('BEGIN IMMEDIATE');
  try {
    const raced = savedResult();
    const now = clock();
    if (raced) {
      const result = readBooking(db, raced, now);
      db.exec('COMMIT');
      return { status: 200, result };
    }
    const type = db.prepare('SELECT * FROM meeting_types WHERE id = ?').get(input.meetingTypeId);
    if (!type) throw new ApiFailure(404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    if (type.deleted)
      throw new ApiFailure(
        409,
        'MEETING_TYPE_UNAVAILABLE',
        'Тип встречи недоступен для новой записи',
      );
    const endsAt = validateSlot(input.startsAt, Number(type.durationMinutes), now);
    if (
      db
        .prepare(
          "SELECT id FROM bookings WHERE status = 'confirmed' AND startsAt < ? AND endsAt > ? LIMIT 1",
        )
        .get(endsAt, input.startsAt)
    )
      throw new ApiFailure(409, 'SLOT_CONFLICT', 'Это время уже занято. Выберите другой слот');
    const inserted = db
      .prepare(`
      INSERT INTO bookings (meetingTypeId, startsAt, endsAt, guestName, guestEmail, note, requestId, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')
    `)
      .run(
        input.meetingTypeId,
        input.startsAt,
        endsAt,
        input.guestName,
        input.guestEmail,
        input.note ?? '',
        input.requestId,
      );
    const result = readBooking(db, Number(inserted.lastInsertRowid), now);
    db.exec('COMMIT');
    return { status: 201, result };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
