import { useRef, useState } from 'react';
import { Modal } from '@mantine/core';
import { cancelBooking, getBooking, type Booking, type BookingResult } from '@calendar/api-client';
import { intervalLabel } from './AvailabilityCalendar';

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
  async function send(read = false) {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const options = { baseUrl: window.location.origin, path: { id: booking.id } };
      const result = await (read ? getBooking(options) : cancelBooking(options));
      if (result.data) {
        if (
          result.data.booking.status === 'cancelled' ||
          result.data.booking.endsAt <= result.data.serverNow
        )
          resolved(result.data);
        else setFailure('Запись пока не отменена. Можно повторить отмену.');
      } else {
        setFailure(
          result.response && result.response.status < 500
            ? (result.error?.message ?? 'Не удалось выполнить запрос')
            : 'Не удалось подтвердить результат отмены. Повторите отмену или проверьте состояние.',
        );
      }
    } catch {
      setFailure(
        'Не удалось подтвердить результат отмены. Проверьте соединение и повторите отмену или проверьте состояние.',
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
        <div role="alert">
          <p>{failure}</p>
          <button disabled={pending} onClick={() => void send(true)}>
            Проверить состояние
          </button>
        </div>
      )}
      <div className="form-actions">
        <button data-autofocus disabled={pending} onClick={close}>
          Не отменять
        </button>
        <button disabled={pending} onClick={() => void send()}>
          {pending ? 'Отменяем…' : 'Отменить встречу'}
        </button>
      </div>
    </Modal>
  );
}
