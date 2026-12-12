import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  createBooking,
  getBooking,
  type ApiError,
  type BookingResult,
  type CreateBooking,
  type MeetingType,
  type Slot,
} from '@calendar/api-client';
import {
  AvailabilityCalendar,
  deviceTimeZone,
  guestZone,
  intervalLabel,
} from './AvailabilityCalendar';
import { CancelBooking } from './CancelBooking';

export function BookingFlow({ type }: { type: MeetingType }) {
  const navigate = useNavigate();
  const [selected, setSelected] = useState<{ slot: Slot; timeZone: string }>();
  const [values, setValues] = useState({ guestName: '', guestEmail: '', note: '' });
  const [failure, setFailure] = useState<ApiError>();
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [revision, setRevision] = useState(0);
  const attempt = useRef<CreateBooking | undefined>(undefined);
  const sending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (selected) heading.current?.focus();
  }, [selected]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!selected || sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    attempt.current ??= {
      ...values,
      meetingTypeId: type.id,
      startsAt: selected.slot.startsAt,
      requestId: crypto.randomUUID(),
    };
    try {
      const result = await createBooking({
        baseUrl: window.location.origin,
        body: attempt.current,
      });
      if (result.data) {
        await navigate({ to: '/bookings/$id', params: { id: String(result.data.booking.id) } });
      } else if (result.error && result.response && result.response.status < 500) {
        setUnknown(false);
        setFailure(result.error);
        attempt.current = undefined;
        if (
          [
            'SLOT_CONFLICT',
            'SLOT_IN_PAST',
            'SLOT_OUTSIDE_WINDOW',
            'SLOT_OUTSIDE_WORKING_HOURS',
            'SLOT_OFF_GRID',
            'MEETING_TYPE_UNAVAILABLE',
          ].includes(result.error.code)
        ) {
          setSelected(undefined);
          setRevision((value) => value + 1);
        }
      } else {
        // Even a proxy/server failure may hide a committed response. Freeze the
        // payload until its outcome is resolved; retry never creates a new UUID.
        setUnknown(true);
        setFailure({
          code: result.error?.code ?? 'UNKNOWN_RESULT',
          message: `${result.error?.message ? `${result.error.message}. ` : ''}Не удалось подтвердить результат. Повторите прежнюю попытку.`,
        });
      }
    } catch {
      setUnknown(true);
      setFailure({
        code: 'UNKNOWN_RESULT',
        message:
          'Не удалось подтвердить результат. Проверьте соединение и повторите прежнюю попытку.',
      });
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return (
    <>
      {failure && <p role="alert">{failure.message}</p>}
      {!selected ? (
        <AvailabilityCalendar
          key={revision}
          meetingTypeId={type.id}
          onSelect={(slot, timeZone) => {
            attempt.current = undefined;
            setSelected({ slot, timeZone });
          }}
        />
      ) : (
        <section aria-label="Подтверждение записи">
          <h2 tabIndex={-1} ref={heading}>
            Подтверждение записи
          </h2>
          <p>
            {type.name} · {type.durationMinutes} мин
          </p>
          <p>{intervalLabel(selected.slot, selected.timeZone)}</p>
          <p>Часовой пояс: {selected.timeZone}</p>
          {guestZone(deviceTimeZone()).fallback && (
            <p role="alert">Не удалось определить часовой пояс устройства. Используется Москва.</p>
          )}
          <p className="notice">Время не удерживается до подтверждения записи.</p>
          <form className="type-form" noValidate onSubmit={(event) => void submit(event)}>
            {(['guestName', 'guestEmail', 'note'] as const).map((field) => {
              const error = failure?.fieldErrors?.find((item) => item.field === field)?.message;
              const props = {
                id: field,
                name: field,
                value: values[field],
                disabled: pending || unknown,
                'aria-invalid': Boolean(error),
                'aria-describedby': error ? `${field}-error` : undefined,
                onChange: (event: { target: { value: string } }) => {
                  attempt.current = undefined;
                  setValues({ ...values, [field]: event.target.value });
                },
              };
              return (
                <div key={field}>
                  <label htmlFor={field}>
                    {{ guestName: 'Имя', guestEmail: 'Email', note: 'Заметка' }[field]}
                  </label>
                  {field === 'note' ? (
                    <textarea {...props} rows={4} />
                  ) : (
                    <input
                      {...props}
                      type={field === 'guestEmail' ? 'email' : 'text'}
                      autoComplete={field === 'guestEmail' ? 'email' : 'name'}
                    />
                  )}
                  {error && (
                    <p className="field-error" id={`${field}-error`}>
                      {error}
                    </p>
                  )}
                </div>
              );
            })}
            <div className="form-actions">
              <button
                type="button"
                disabled={pending || unknown}
                onClick={() => {
                  setSelected(undefined);
                  attempt.current = undefined;
                }}
              >
                Назад к календарю
              </button>
              <button type="submit" className="primary-link" disabled={pending}>
                {pending
                  ? 'Подтверждаем…'
                  : unknown
                    ? 'Повторить прежнюю попытку'
                    : 'Подтвердить запись'}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}

export function BookingPage({ id }: { id: string }) {
  const [result, setResult] = useState<BookingResult>();
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const statusHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (
      result?.booking.status === 'cancelled' ||
      (result && result.booking.endsAt <= result.serverNow)
    )
      statusHeading.current?.focus();
  }, [result]);
  const { timeZone, fallback } = guestZone(deviceTimeZone());
  useEffect(() => {
    let active = true;
    getBooking({ baseUrl: window.location.origin, path: { id: Number(id) } })
      .then((response) => {
        if (!active) return;
        if (response.data) {
          setResult(response.data);
          setState('ready');
        } else
          setState(
            response.response?.status === 404 || response.response?.status === 400
              ? 'missing'
              : 'error',
          );
      })
      .catch(() => {
        if (active) setState('error');
      });
    return () => {
      active = false;
    };
  }, [id, revision]);
  const booking = result?.booking;
  const ended = booking && result && booking.endsAt <= result.serverNow;
  return (
    <main className="types-page booking-page">
      {state === 'loading' && <output>Загружаем бронирование…</output>}
      {state === 'missing' && <h1>Бронирование не найдено</h1>}
      {state === 'error' && (
        <div role="alert">
          <p>Не удалось загрузить бронирование</p>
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
      {state === 'ready' && booking && (
        <>
          <h1 tabIndex={-1} ref={statusHeading}>
            {booking.status === 'cancelled'
              ? 'Встреча отменена'
              : ended
                ? 'Время встречи прошло'
                : 'Запись подтверждена'}
          </h1>
          <article className="type-card booking-details" aria-label="Детали встречи">
            <h2>{booking.meetingTypeName}</h2>
            <p>{booking.durationMinutes} мин</p>
            <p>{intervalLabel(booking, timeZone)}</p>
            <p>Часовой пояс: {timeZone}</p>
            {fallback && (
              <p role="alert">
                Не удалось определить часовой пояс устройства. Используется Москва.
              </p>
            )}
            {booking.meetingTypeDeleted && booking.status === 'confirmed' && !ended && (
              <p role="alert">
                Тип встречи удалён, новая запись недоступна. Ваше бронирование остаётся в силе
              </p>
            )}
            <dl>
              <dt>Имя</dt>
              <dd>{booking.guestName}</dd>
              <dt>Email</dt>
              <dd>{booking.guestEmail}</dd>
              {booking.note && (
                <>
                  <dt>Заметка</dt>
                  <dd className="type-description">{booking.note}</dd>
                </>
              )}
            </dl>
            {booking.status === 'confirmed' && !ended && (
              <button ref={cancelTrigger} onClick={() => setCancelling(true)}>
                Отменить встречу
              </button>
            )}
          </article>
          {cancelling && (
            <CancelBooking
              booking={booking}
              timeZone={timeZone}
              close={() => {
                setCancelling(false);
                cancelTrigger.current?.focus();
              }}
              resolved={(current) => {
                setCancelling(false);
                setResult(current);
              }}
            />
          )}
          <p>
            Сохраните постоянную ссылку:{' '}
            <Link to="/bookings/$id" params={{ id: String(booking.id) }}>
              {window.location.origin}/bookings/{booking.id}
            </Link>
          </p>
        </>
      )}
      <Link to="/book">Все типы встреч</Link>
    </main>
  );
}
