import { useEffect, useState } from 'react';
import { getAvailability, type Availability, type Slot } from '@calendar/api-client';

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function guestZone(timeZone: string | undefined) {
  try {
    if (!timeZone) throw new Error('Missing device zone');
    new Intl.DateTimeFormat('ru', { timeZone }).format();
    return { timeZone, fallback: false };
  } catch {
    return { timeZone: 'Europe/Moscow', fallback: true };
  }
}

function localDate(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function intervalLabel(slot: Slot, timeZone: string) {
  const format = new Intl.DateTimeFormat('ru', {
    timeZone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${format.format(new Date(slot.startsAt))} — ${format.format(new Date(slot.endsAt))}`;
}

function Calendar({
  availability,
  timeZone: deviceZone,
  onSelect,
}: {
  availability: Availability;
  timeZone: string | undefined;
  onSelect?: (slot: Slot, timeZone: string) => void;
}) {
  const { timeZone, fallback } = guestZone(deviceZone);
  const byDay = new Map<string, Slot[]>();
  for (const slot of availability.slots) {
    const date = localDate(slot.startsAt, timeZone);
    byDay.set(date, [...(byDay.get(date) ?? []), slot]);
  }
  // Convert the owner's existing window, never calculate a second guest window.
  const rangeStart = localDate(`${availability.windowStartDate}T00:00:00.000+03:00`, timeZone);
  const rangeEnd = localDate(`${availability.windowEndDate}T23:59:59.999+03:00`, timeZone);
  const firstDay = byDay.keys().next().value ?? rangeStart;
  const [selectedDate, setSelectedDate] = useState(firstDay);
  const [month, setMonth] = useState(firstDay.slice(0, 7));
  const [selectedSlot, setSelectedSlot] = useState<Slot>();
  const monthStart = new Date(`${month}-01T00:00:00.000Z`);
  const weekdayOffset = (monthStart.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0),
  ).getUTCDate();
  function changeMonth(offset: number) {
    const nextMonth = new Date(
      Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + offset, 1),
    )
      .toISOString()
      .slice(0, 7);
    setMonth(nextMonth);
    setSelectedDate([...byDay.keys()].find((date) => date.startsWith(nextMonth)) ?? '');
    setSelectedSlot(undefined);
  }
  const cells = Array.from(
    { length: Math.ceil((weekdayOffset + daysInMonth) / 7) * 7 },
    (_, index) => {
      const day = index - weekdayOffset + 1;
      return day >= 1 && day <= daysInMonth
        ? `${month}-${String(day).padStart(2, '0')}`
        : undefined;
    },
  );
  return (
    <section className="availability" aria-label="Свободное время">
      <h2>Свободное время</h2>
      <p>Часовой пояс: {timeZone}</p>
      {fallback && (
        <p role="alert">Не удалось определить часовой пояс устройства. Используется Москва.</p>
      )}
      <p>
        Диапазон местных дат: {rangeStart} — {rangeEnd}
      </p>
      {availability.slots.length === 0 ? (
        <p>Свободных слотов в этом окне нет</p>
      ) : (
        <>
          <div className="calendar-navigation">
            <button
              aria-label="Предыдущий месяц"
              disabled={month <= rangeStart.slice(0, 7)}
              onClick={() => changeMonth(-1)}
            >
              ←
            </button>
            <h3 aria-live="polite">
              {new Intl.DateTimeFormat('ru', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              }).format(monthStart)}
            </h3>
            <button
              aria-label="Следующий месяц"
              disabled={month >= rangeEnd.slice(0, 7)}
              onClick={() => changeMonth(1)}
            >
              →
            </button>
          </div>
          <table className="calendar-month" aria-label="Календарь свободных дат">
            <thead>
              <tr>
                {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => (
                  <th scope="col" key={day}>
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: cells.length / 7 }, (_, week) => (
                <tr key={week}>
                  {cells.slice(week * 7, week * 7 + 7).map((date, index) => (
                    <td key={date ?? index}>
                      {date && (
                        <button
                          aria-label={date}
                          aria-pressed={selectedDate === date}
                          disabled={!byDay.has(date)}
                          onClick={() => {
                            setSelectedDate(date);
                            setSelectedSlot(undefined);
                          }}
                        >
                          {Number(date.slice(-2))}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <h3>
            {selectedDate ? `Слоты на ${selectedDate}` : 'В этом месяце свободных слотов нет'}
          </h3>
          <div className="slot-list">
            {(byDay.get(selectedDate) ?? []).map((slot) => (
              <button
                key={slot.startsAt}
                aria-pressed={selectedSlot?.startsAt === slot.startsAt}
                onClick={() => {
                  setSelectedSlot(slot);
                  onSelect?.(slot, timeZone);
                }}
              >
                {intervalLabel(slot, timeZone)}
              </button>
            ))}
          </div>
          {selectedSlot && <output>Выбрано: {intervalLabel(selectedSlot, timeZone)}</output>}
        </>
      )}
      <p className="notice">Время не удерживается до подтверждения записи.</p>
    </section>
  );
}

export function AvailabilityCalendar({
  meetingTypeId,
  timeZone = deviceTimeZone(),
  onSelect,
}: {
  meetingTypeId: number;
  timeZone?: string;
  onSelect?: (slot: Slot, timeZone: string) => void;
}) {
  const [availability, setAvailability] = useState<Availability>();
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'missing'>('loading');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    getAvailability({ baseUrl: window.location.origin, path: { id: meetingTypeId } })
      .then((result) => {
        if (!active) return;
        if (result.data) {
          setAvailability(result.data);
          setState('ready');
        } else setState(result.response?.status === 404 ? 'missing' : 'error');
      })
      .catch(() => {
        if (active) setState('error');
      });
    return () => {
      active = false;
    };
  }, [meetingTypeId, revision]);
  return (
    <>
      {state === 'loading' && <output>Загружаем свободное время…</output>}
      {state === 'missing' && <p role="alert">Тип встречи недоступен</p>}
      {state === 'error' && (
        <div role="alert">
          <p>Не удалось загрузить свободное время</p>
          <button
            onClick={() => {
              setState('loading');
              setRevision((value) => value + 1);
            }}
          >
            Повторить
          </button>
        </div>
      )}
      {state === 'ready' && availability && (
        <Calendar
          key={`${meetingTypeId}-${revision}-${timeZone}`}
          availability={availability}
          timeZone={timeZone}
          onSelect={onSelect}
        />
      )}
    </>
  );
}
