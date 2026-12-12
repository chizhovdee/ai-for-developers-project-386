import { ApiFailure } from './meeting-types.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// Europe/Moscow has used UTC+03:00 without seasonal changes since 2014.
const MOSCOW_OFFSET = 3 * 60 * MINUTE;

function windowFirstDay(now: Date) {
  const ownerNow = new Date(now.getTime() + MOSCOW_OFFSET);
  return (
    Date.UTC(ownerNow.getUTCFullYear(), ownerNow.getUTCMonth(), ownerNow.getUTCDate()) +
    (ownerNow.getUTCHours() >= 18 ? DAY : 0)
  );
}

export function validateSlot(start: number, durationMinutes: number, now: Date) {
  if (start <= now.getTime())
    throw new ApiFailure(400, 'SLOT_IN_PAST', 'Начало встречи уже прошло. Выберите другое время');
  const ownerStart = new Date(start + MOSCOW_OFFSET);
  const day = Date.UTC(
    ownerStart.getUTCFullYear(),
    ownerStart.getUTCMonth(),
    ownerStart.getUTCDate(),
  );
  const firstDay = windowFirstDay(now);
  if (day < firstDay || day >= firstDay + 14 * DAY)
    throw new ApiFailure(
      400,
      'SLOT_OUTSIDE_WINDOW',
      'Время вне актуального окна записи. Выберите другой слот',
    );
  const opening = day + 9 * 60 * MINUTE - MOSCOW_OFFSET;
  const end = start + durationMinutes * MINUTE;
  if ([0, 6].includes(ownerStart.getUTCDay()) || start < opening || end > opening + 9 * 60 * MINUTE)
    throw new ApiFailure(400, 'SLOT_OUTSIDE_WORKING_HOURS', 'Интервал вне рабочего времени');
  if ((start - opening) % (5 * MINUTE) !== 0)
    throw new ApiFailure(400, 'SLOT_OFF_GRID', 'Начало должно соответствовать шагу 5 минут');
  return end;
}

export function calculateAvailability(
  durationMinutes: number,
  now: Date,
  occupied: { startsAt: number; endsAt: number }[],
) {
  const firstDay = windowFirstDay(now);
  const slots: { startsAt: string; endsAt: string }[] = [];
  for (let day = firstDay; day < firstDay + 14 * DAY; day += DAY) {
    const weekday = new Date(day).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const opening = day + 9 * 60 * MINUTE - MOSCOW_OFFSET;
    const closing = opening + 9 * 60 * MINUTE;
    for (let start = opening; start + durationMinutes * MINUTE <= closing; start += 5 * MINUTE) {
      const end = start + durationMinutes * MINUTE;
      if (start <= now.getTime()) continue;
      if (occupied.some((booking) => start < booking.endsAt && end > booking.startsAt)) continue;
      slots.push({ startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() });
    }
  }
  return {
    serverNow: now.toISOString(),
    ownerTimeZone: 'Europe/Moscow',
    windowStartDate: new Date(firstDay).toISOString().slice(0, 10),
    windowEndDate: new Date(firstDay + 13 * DAY).toISOString().slice(0, 10),
    slots,
  };
}
