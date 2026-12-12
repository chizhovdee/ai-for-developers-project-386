const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// Europe/Moscow has used UTC+03:00 without seasonal changes since 2014.
const MOSCOW_OFFSET = 3 * 60 * MINUTE;

export function calculateAvailability(
  durationMinutes: number,
  now: Date,
  occupied: { startsAt: number; endsAt: number }[],
) {
  const ownerNow = new Date(now.getTime() + MOSCOW_OFFSET);
  const firstDay =
    Date.UTC(ownerNow.getUTCFullYear(), ownerNow.getUTCMonth(), ownerNow.getUTCDate()) +
    (ownerNow.getUTCHours() >= 18 ? DAY : 0);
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
