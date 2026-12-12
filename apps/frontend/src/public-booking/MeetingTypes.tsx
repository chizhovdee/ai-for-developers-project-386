import { Button, Alert } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import { MeetingTypeCard } from '../meeting-types/MeetingTypeCard';
import { apiFailure, useMeetingTypes, usePublicType } from '../server-state';
import { BookingFlow } from './BookingFlow';

export function MeetingTypes() {
  const query = useMeetingTypes();
  return (
    <main className="types-page">
      <p className="eyebrow">Для гостей</p>
      <h1>Типы встреч</h1>
      {query.isFetching && <output>Загружаем типы встреч…</output>}
      {query.isError && !query.isFetching && (
        <Alert role="alert" color="orange">
          <p>Не удалось загрузить типы встреч</p>
          <Button onClick={() => void query.refetch()}>Повторить</Button>
        </Alert>
      )}
      {query.data?.items.length === 0 && <p>Типов встреч пока нет</p>}
      <div className="type-list">
        {query.data?.items.map((item) => (
          <MeetingTypeCard key={item.id} item={item} />
        ))}
      </div>
      <Link to="/">На главную</Link>
    </main>
  );
}

export function MeetingTypePage({ code }: { code: string }) {
  return <TypeDetails key={code} code={code} />;
}

function TypeDetails({ code }: { code: string }) {
  const query = usePublicType(code);
  const failure = apiFailure(query.error);
  const unavailable = failure?.code === 'MEETING_TYPE_UNAVAILABLE';
  const missing = failure?.status === 404 || failure?.status === 400;
  const item = query.data;
  return (
    <main className="types-page">
      {query.isFetching && <output>Загружаем тип встречи…</output>}
      {!query.isFetching &&
        query.isError &&
        (unavailable ? (
          <>
            <h1>Тип встречи недоступен</h1>
            <p>Тип встречи удалён, новая запись недоступна.</p>
          </>
        ) : missing ? (
          <h1>Тип встречи не найден</h1>
        ) : (
          <Alert role="alert" color="orange">
            <p>Не удалось загрузить тип встречи</p>
            <Button onClick={() => void query.refetch()}>Повторить</Button>
          </Alert>
        ))}
      {!query.isFetching && !query.isError && item && (
        <>
          <h1>{item.name}</h1>
          <p className="type-description">{item.description}</p>
          <p>{item.durationMinutes} мин</p>
          <BookingFlow type={item} />
        </>
      )}
      <Link to="/book">Все типы встреч</Link>
    </main>
  );
}
