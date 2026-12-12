import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Alert, Button, Group, Modal, TextInput, Textarea } from '@mantine/core';
import { Link } from '@tanstack/react-router';
import type { ApiError, MeetingType } from '@calendar/api-client';
import { OwnerNavigation } from '../OwnerNavigation';
import { MeetingTypeCard } from '../meeting-types/MeetingTypeCard';
import { apiFailure, useCreateType, useDeleteType, useMeetingTypes } from '../server-state';
import './owner-types.css';

function DeleteType({
  item,
  close,
  deleted,
}: {
  item: MeetingType;
  close: () => void;
  deleted: () => void;
}) {
  const mutation = useDeleteType(item);
  const [failure, setFailure] = useState<string>();
  const sending = useRef(false);
  async function remove() {
    if (sending.current) return;
    sending.current = true;
    setFailure(undefined);
    try {
      await mutation.mutateAsync({ path: { id: item.id } });
      deleted();
    } catch (error) {
      setFailure(
        apiFailure(error)?.message ??
          'Не удалось подтвердить удаление. Проверьте соединение и повторите запрос',
      );
    } finally {
      sending.current = false;
    }
  }
  const pending = mutation.isPending;
  return (
    <Modal
      opened
      onClose={() => {
        if (!sending.current) close();
      }}
      title="Удалить тип встречи?"
      closeButtonProps={{ 'aria-label': 'Закрыть', disabled: pending }}
    >
      <p className="type-description">{item.name}</p>
      <p>
        Новые записи станут недоступны. Существующие бронирования останутся в силе и продолжат
        занимать время. Публичный код останется занятым.
      </p>
      {failure && (
        <Alert role="alert" color="orange">
          {failure}
        </Alert>
      )}
      <Group justify="flex-end" mt="md">
        <Button variant="default" data-autofocus disabled={pending} onClick={close}>
          Не удалять
        </Button>
        <Button disabled={pending} onClick={() => void remove()}>
          {pending ? 'Удаляем…' : 'Удалить'}
        </Button>
      </Group>
    </Modal>
  );
}

function CreateType({ close }: { close: () => void }) {
  const [values, setValues] = useState({
    code: '',
    name: '',
    description: '',
    durationMinutes: '',
  });
  const [failure, setFailure] = useState<ApiError>();
  const mutation = useCreateType();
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
    setFailure(undefined);
    try {
      await mutation.mutateAsync({
        body: {
          ...values,
          durationMinutes: values.durationMinutes === '' ? NaN : Number(values.durationMinutes),
        },
      });
      if (active.current) close();
    } catch (error) {
      if (active.current)
        setFailure(
          apiFailure(error) ?? {
            code: 'NETWORK_ERROR',
            message: 'Не удалось создать тип. Проверьте соединение и список перед повтором',
          },
        );
    } finally {
      sending.current = false;
    }
  }
  const labels = {
    code: 'Публичный код',
    name: 'Название',
    description: 'Описание',
    durationMinutes: 'Длительность, минуты',
  };
  return (
    <form className="owner-type-form" onSubmit={(event) => void submit(event)} noValidate>
      <p>
        Код: 1–64 строчных латинских буквы или цифры, одиночные дефисы внутри. Название до 100,
        описание до 2000 символов. Длительность 5–480 минут, шаг 5.
      </p>
      {failure && (
        <Alert role="alert" color="orange">
          {failure.message}
        </Alert>
      )}
      {(Object.keys(labels) as (keyof typeof labels)[]).map((field) => {
        const error = failure?.fieldErrors?.find((item) => item.field === field)?.message;
        const props = {
          id: field,
          name: field,
          label: labels[field],
          error,
          value: values[field],
          disabled: mutation.isPending,
          'aria-invalid': Boolean(error),
          onChange: (event: { target: { value: string } }) =>
            setValues({ ...values, [field]: event.target.value }),
        };
        return field === 'description' ? (
          <Textarea key={field} {...props} rows={4} />
        ) : (
          <TextInput
            key={field}
            {...props}
            data-autofocus={field === 'code' || undefined}
            type={field === 'durationMinutes' ? 'number' : 'text'}
            {...(field === 'durationMinutes' ? { min: 5, max: 480, step: 5 } : {})}
          />
        );
      })}
      <Group justify="flex-end">
        <Button variant="default" type="button" onClick={close}>
          Отмена
        </Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? 'Создаём…' : 'Создать'}
        </Button>
      </Group>
    </form>
  );
}

export function OwnerTypes() {
  const query = useMeetingTypes();
  const [opened, setOpened] = useState(false);
  const [deleting, setDeleting] = useState<MeetingType>();
  const deleteTrigger = useRef<HTMLElement | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  return (
    <main className="types-page">
      <OwnerNavigation />
      <p className="eyebrow">Владелец календаря</p>
      <h1>Типы встреч</h1>
      <p className="notice">
        Учебный проект без защиты доступа. Используйте только вымышленные данные.
      </p>
      <Button ref={createButton} my="lg" onClick={() => setOpened(true)}>
        Создать тип встречи
      </Button>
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
          <MeetingTypeCard
            key={item.id}
            item={item}
            onDelete={() => {
              deleteTrigger.current = document.activeElement as HTMLElement;
              setDeleting(item);
            }}
          />
        ))}
      </div>
      <Link to="/">На главную</Link>
      {deleting && (
        <DeleteType
          item={deleting}
          close={() => {
            setDeleting(undefined);
            deleteTrigger.current?.focus();
          }}
          deleted={() => {
            setDeleting(undefined);
            createButton.current?.focus();
          }}
        />
      )}
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Новый тип встречи"
        closeButtonProps={{ 'aria-label': 'Закрыть' }}
      >
        {opened && <CreateType close={() => setOpened(false)} />}
      </Modal>
    </main>
  );
}
