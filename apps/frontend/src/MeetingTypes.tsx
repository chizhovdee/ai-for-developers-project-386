import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import { BookingFlow } from './Booking';
import { OwnerNavigation } from './OwnerNavigation';
import {
  createMeetingType,
  getMeetingTypeByCode,
  listMeetingTypes,
  type ApiError,
  type MeetingType,
} from '@calendar/api-client';

const apiOptions = () => ({ baseUrl: window.location.origin });

function TypeCard({ item, owner = false }: { item: MeetingType; owner?: boolean }) {
  return (
    <article className="type-card">
      <h2>{item.name}</h2>
      <p className="type-description">{item.description}</p>
      <p>{item.durationMinutes} мин</p>
      <Link to="/book/$code" params={{ code: item.code }}>
        {owner ? `${window.location.origin}/book/${item.code}` : 'Подробнее'}
      </Link>
    </article>
  );
}

function CreateType({ close, created }: { close: () => void; created: () => void }) {
  const [values, setValues] = useState({
    code: '',
    name: '',
    description: '',
    durationMinutes: '',
  });
  const [failure, setFailure] = useState<ApiError>();
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const result = await createMeetingType({
        ...apiOptions(),
        body: {
          ...values,
          durationMinutes: values.durationMinutes === '' ? NaN : Number(values.durationMinutes),
        },
      });
      if (result.data) {
        created();
        if (active.current) close();
      } else if (active.current) {
        setFailure(
          result.error ?? {
            code: 'NETWORK_ERROR',
            message: 'Не удалось создать тип. Повторите запрос',
          },
        );
      }
    } catch {
      if (active.current)
        setFailure({
          code: 'NETWORK_ERROR',
          message: 'Не удалось создать тип. Проверьте соединение и список перед повтором',
        });
    } finally {
      sending.current = false;
      if (active.current) setPending(false);
    }
  }

  const labels = {
    code: 'Публичный код',
    name: 'Название',
    description: 'Описание',
    durationMinutes: 'Длительность, минуты',
  };
  return (
    <form className="type-form" onSubmit={(event) => void submit(event)} noValidate>
      <p>
        Код: 1–64 строчных латинских буквы или цифры, одиночные дефисы внутри. Название до 100,
        описание до 2000 символов. Длительность 5–480 минут, шаг 5.
      </p>
      {failure && <p role="alert">{failure.message}</p>}
      {(Object.keys(labels) as (keyof typeof labels)[]).map((field) => {
        const error = failure?.fieldErrors?.find((item) => item.field === field)?.message;
        const props = {
          id: field,
          name: field,
          value: values[field],
          disabled: pending,
          'aria-invalid': Boolean(error),
          'aria-describedby': error ? `${field}-error` : undefined,
          onChange: (event: { target: { value: string } }) =>
            setValues({ ...values, [field]: event.target.value }),
        };
        return (
          <div key={field}>
            <label htmlFor={field}>{labels[field]}</label>
            {field === 'description' ? (
              <textarea {...props} rows={4} />
            ) : (
              <input
                {...props}
                data-autofocus={field === 'code' || undefined}
                type={field === 'durationMinutes' ? 'number' : 'text'}
                {...(field === 'durationMinutes' ? { min: 5, max: 480, step: 5 } : {})}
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
        <button type="button" onClick={close}>
          Отмена
        </button>
        <button className="primary-link" type="submit" disabled={pending}>
          {pending ? 'Создаём…' : 'Создать'}
        </button>
      </div>
    </form>
  );
}

export function MeetingTypes({ owner = false }: { owner?: boolean }) {
  const [items, setItems] = useState<MeetingType[]>();
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    let active = true;
    listMeetingTypes(apiOptions())
      .then((result) => {
        if (!active) return;
        if (result.data) {
          setItems(result.data.items);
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

  return (
    <main className="types-page">
      {owner && <OwnerNavigation />}
      <p className="eyebrow">{owner ? 'Владелец календаря' : 'Для гостей'}</p>
      <h1>Типы встреч</h1>
      {owner && (
        <>
          <p className="notice">
            Учебный проект без защиты доступа. Используйте только вымышленные данные.
          </p>
          <button className="primary-link" onClick={() => setOpened(true)}>
            Создать тип встречи
          </button>
        </>
      )}
      {state === 'loading' && <output>Загружаем типы встреч…</output>}
      {state === 'error' && (
        <div role="alert">
          <p>Не удалось загрузить типы встреч</p>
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
      {state === 'ready' && items?.length === 0 && <p>Типов встреч пока нет</p>}
      <div className="type-list">
        {items?.map((item) => (
          <TypeCard key={item.id} item={item} owner={owner} />
        ))}
      </div>
      <Link to="/">На главную</Link>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Новый тип встречи"
        closeButtonProps={{ 'aria-label': 'Закрыть' }}
      >
        {opened && (
          <CreateType
            close={() => setOpened(false)}
            created={() => {
              setState('loading');
              setRevision((value) => value + 1);
            }}
          />
        )}
      </Modal>
    </main>
  );
}

export function MeetingTypePage({ code }: { code: string }) {
  return <TypeDetails key={code} code={code} />;
}

function TypeDetails({ code }: { code: string }) {
  const [item, setItem] = useState<MeetingType>();
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    getMeetingTypeByCode({ ...apiOptions(), path: { code } })
      .then((result) => {
        if (!active) return;
        if (result.data) {
          setItem(result.data);
          setState('ready');
        } else
          setState(
            result.response?.status === 404 || result.response?.status === 400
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
  }, [code, revision]);
  return (
    <main className="types-page">
      {state === 'loading' && <output>Загружаем тип встречи…</output>}
      {state === 'missing' && <h1>Тип встречи не найден</h1>}
      {state === 'error' && (
        <div role="alert">
          <p>Не удалось загрузить тип встречи</p>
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
      {state === 'ready' && item && (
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
