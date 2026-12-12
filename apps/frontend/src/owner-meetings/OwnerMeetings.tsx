import { useRef, useState } from 'react';
import { Button, Alert, Card } from '@mantine/core';
import type { Booking } from '@calendar/api-client';
import { intervalLabel } from '../time';
import { OwnerNavigation } from '../OwnerNavigation';
import { CancelBooking } from '../booking/CancelBooking';
import { useOwnerMeetings } from '../server-state';

export function OwnerMeetings() {
  const query = useOwnerMeetings();
  const snapshot = query.data;
  const [cancelling, setCancelling] = useState<Booking>();
  const [notice, setNotice] = useState<string>();
  const cancelTrigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  function refresh() {
    void query.refetch();
  }

  return (
    <main className="types-page booking-page">
      <OwnerNavigation />
      <p className="eyebrow">Владелец календаря</p>
      <h1 tabIndex={-1} ref={heading}>
        Предстоящие и текущие встречи
      </h1>
      <p className="notice">
        Учебный проект без авторизации и защиты доступа. Используйте только вымышленные данные.
      </p>
      <p>Часовой пояс: Москва (Europe/Moscow)</p>
      <p>Это снимок списка. Для получения актуальных данных нажмите «Обновить».</p>
      <Button onClick={refresh} disabled={query.isFetching || Boolean(cancelling)}>
        Обновить
      </Button>
      {notice && <output className="operation-status">{notice}</output>}
      {query.isFetching && (
        <output>{snapshot ? 'Обновляем встречи…' : 'Загружаем встречи…'}</output>
      )}
      {query.isError && !query.isFetching && (
        <Alert color="orange" role="alert">
          <p>
            {snapshot
              ? 'Не удалось обновить встречи. Показан прежний список.'
              : 'Не удалось загрузить встречи'}
          </p>
          {!snapshot && <Button onClick={refresh}>Повторить</Button>}
        </Alert>
      )}
      {snapshot?.items.length === 0 && <p>Предстоящих встреч пока нет</p>}
      <div className="type-list">
        {snapshot?.items.map((meeting) => (
          <Card component="article" key={meeting.id} className="type-card booking-details">
            <h2>{meeting.meetingTypeName}</h2>
            <p>{meeting.durationMinutes} мин</p>
            <p>{intervalLabel(meeting, 'Europe/Moscow')}</p>
            <dl>
              <dt>Имя</dt>
              <dd>{meeting.guestName}</dd>
              <dt>Email</dt>
              <dd>{meeting.guestEmail}</dd>
              {meeting.note && (
                <>
                  <dt>Заметка</dt>
                  <dd className="type-description">{meeting.note}</dd>
                </>
              )}
            </dl>
            <Button
              aria-label={`Отменить встречу ${meeting.meetingTypeName} — ${meeting.guestName}`}
              disabled={query.isFetching}
              onClick={() => {
                cancelTrigger.current = document.activeElement as HTMLElement;
                setNotice(undefined);
                setCancelling(meeting);
              }}
            >
              Отменить встречу
            </Button>
          </Card>
        ))}
      </div>
      {cancelling && (
        <CancelBooking
          booking={cancelling}
          timeZone="Europe/Moscow"
          close={() => {
            setCancelling(undefined);
            cancelTrigger.current?.focus();
          }}
          resolved={(result) => {
            setCancelling(undefined);
            setNotice(
              result.booking.status === 'cancelled' ? 'Встреча отменена' : 'Время встречи прошло',
            );
            heading.current?.focus();
            refresh();
          }}
        />
      )}
    </main>
  );
}
