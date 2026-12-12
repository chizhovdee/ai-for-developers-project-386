import { useEffect, useState } from 'react';
import { listBookings, type BookingList } from '@calendar/api-client';
import { intervalLabel } from './AvailabilityCalendar';
import { OwnerNavigation } from './OwnerNavigation';

export function OwnerMeetings() {
  const [snapshot, setSnapshot] = useState<BookingList>();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    listBookings({ baseUrl: window.location.origin })
      .then((response) => {
        if (!active) return;
        if (response.data) {
          setSnapshot(response.data);
          setState('ready');
        } else setState('error');
      })
      .catch(() => {
        if (active) setState('error');
      });
    return () => {
      active = false;
    };
  }, [revision]);

  function refresh() {
    setState('loading');
    setRevision((value) => value + 1);
  }

  return (
    <main className="types-page booking-page">
      <OwnerNavigation />
      <p className="eyebrow">Владелец календаря</p>
      <h1>Предстоящие и текущие встречи</h1>
      <p className="notice">
        Учебный проект без авторизации и защиты доступа. Используйте только вымышленные данные.
      </p>
      <p>Часовой пояс: Москва (Europe/Moscow)</p>
      <p>Это снимок списка. Для получения актуальных данных нажмите «Обновить».</p>
      <button onClick={refresh} disabled={state === 'loading'}>
        Обновить
      </button>
      {state === 'loading' && (
        <output>{snapshot ? 'Обновляем встречи…' : 'Загружаем встречи…'}</output>
      )}
      {state === 'error' && (
        <div role="alert">
          <p>
            {snapshot
              ? 'Не удалось обновить встречи. Показан прежний список.'
              : 'Не удалось загрузить встречи'}
          </p>
          {!snapshot && <button onClick={refresh}>Повторить</button>}
        </div>
      )}
      {snapshot?.items.length === 0 && <p>Предстоящих встреч пока нет</p>}
      <div className="type-list">
        {snapshot?.items.map((meeting) => (
          <article key={meeting.id} className="type-card booking-details">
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
          </article>
        ))}
      </div>
    </main>
  );
}
