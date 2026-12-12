import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Alert, Button, Card } from '@mantine/core';
import { deviceTimeZone, guestZone, intervalLabel } from '../time';
import { apiFailure, useBooking } from '../server-state';
import { CancelBooking } from './CancelBooking';

export function BookingPage({ id }: { id: string }) {
  const query = useBooking(Number(id));
  const result = query.data;
  const failure = apiFailure(query.error);
  const missing = failure?.status === 404 || failure?.status === 400;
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
  const booking = result?.booking;
  const ended = booking && result && booking.endsAt <= result.serverNow;
  return (
    <main className="types-page booking-page">
      {query.isFetching && !result && <output>Загружаем бронирование…</output>}
      {query.isError &&
        !query.isFetching &&
        (missing ? (
          <h1>Бронирование не найдено</h1>
        ) : (
          <Alert role="alert" color="orange">
            <p>Не удалось загрузить бронирование</p>
            <Button onClick={() => void query.refetch()}>Повторить</Button>
          </Alert>
        ))}
      {booking && (
        <>
          <h1 tabIndex={-1} ref={statusHeading}>
            {booking.status === 'cancelled'
              ? 'Встреча отменена'
              : ended
                ? 'Время встречи прошло'
                : 'Запись подтверждена'}
          </h1>
          <Card
            component="article"
            className="type-card booking-details"
            aria-label="Детали встречи"
          >
            <h2>{booking.meetingTypeName}</h2>
            <p>{booking.durationMinutes} мин</p>
            <p>{intervalLabel(booking, timeZone)}</p>
            <p>Часовой пояс: {timeZone}</p>
            {fallback && (
              <Alert role="alert" color="orange">
                Не удалось определить часовой пояс устройства. Используется Москва.
              </Alert>
            )}
            {booking.meetingTypeDeleted && booking.status === 'confirmed' && !ended && (
              <Alert role="alert" color="orange">
                Тип встречи удалён, новая запись недоступна. Ваше бронирование остаётся в силе
              </Alert>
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
              <Button ref={cancelTrigger} onClick={() => setCancelling(true)}>
                Отменить встречу
              </Button>
            )}
          </Card>
          {cancelling && (
            <CancelBooking
              booking={booking}
              timeZone={timeZone}
              close={() => {
                setCancelling(false);
                cancelTrigger.current?.focus();
              }}
              resolved={() => setCancelling(false)}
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
