import { useRef, useState } from 'react';
import { Modal, Button, Alert, Group } from '@mantine/core';
import { type Booking, type BookingResult } from '@calendar/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { getBookingOptions } from '@calendar/api-client/query';
import { intervalLabel } from '../time';
import { apiOptions, apiFailure, recordBooking, useCancelBooking } from '../server-state';

export function CancelBooking({
  booking,
  timeZone,
  close,
  resolved,
}: {
  booking: Booking;
  timeZone: string;
  close: () => void;
  resolved: (result: BookingResult) => void;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string>();
  const sending = useRef(false);
  const mutation = useCancelBooking();
  const cache = useQueryClient();
  async function send(read = false) {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const options = { ...apiOptions(), path: { id: booking.id } };
      const result = await (read
        ? cache.fetchQuery({ ...getBookingOptions(options), staleTime: 0 })
        : mutation.mutateAsync(options));
      if (read) await recordBooking(cache, result);
      if (result.booking.status === 'cancelled' || result.booking.endsAt <= result.serverNow)
        resolved(result);
      else setFailure('Запись пока не отменена. Можно повторить отмену.');
    } catch (error) {
      const failure = apiFailure(error);
      setFailure(
        failure && failure.status < 500
          ? failure.message
          : 'Не удалось подтвердить результат отмены. Проверьте соединение и повторите отмену или проверьте состояние.',
      );
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return (
    <Modal
      opened
      onClose={() => {
        if (!sending.current) close();
      }}
      title="Отменить встречу?"
      closeButtonProps={{ 'aria-label': 'Закрыть', disabled: pending }}
    >
      <p className="type-description">{booking.meetingTypeName}</p>
      <p>{intervalLabel(booking, timeZone)}</p>
      <p>Часовой пояс: {timeZone}</p>
      <p>
        Отмена освободит время после сохранения. Восстановить эту запись нельзя. Отменить можно до
        запланированного окончания, даже если встреча уже началась.
      </p>
      {failure && (
        <Alert color="orange" role="alert">
          <p>{failure}</p>
          <Button disabled={pending} onClick={() => void send(true)}>
            Проверить состояние
          </Button>
        </Alert>
      )}
      <Group justify="flex-end" mt="md">
        <Button variant="default" data-autofocus disabled={pending} onClick={close}>
          Не отменять
        </Button>
        <Button disabled={pending} onClick={() => void send()}>
          {pending ? 'Отменяем…' : 'Отменить встречу'}
        </Button>
      </Group>
    </Modal>
  );
}
