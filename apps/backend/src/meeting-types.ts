import type { DatabaseSync } from 'node:sqlite';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fieldErrors?: { field: string; message: string }[],
  ) {
    super(message);
  }
}

// Serialize with confirmation's writer transaction. Success is reported only
// after commit; a failed commit leaves neither deletion nor an open transaction.
export function deleteMeetingType(db: DatabaseSync, id: number) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT id FROM meeting_types WHERE id = ?').get(id))
      throw new ApiFailure(404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    db.prepare('UPDATE meeting_types SET deleted = 1 WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function invalid(field: string, message: string): never {
  throw new ApiFailure(400, 'VALIDATION_ERROR', 'Проверьте поля формы', [{ field, message }]);
}

export function validateCode(code: string) {
  if (code.length < 1 || code.length > 64 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(code)) {
    invalid('code', 'Код: 1–64 строчных латинских буквы или цифры, одиночные дефисы только внутри');
  }
  return code;
}

export function validateMeetingType(body: unknown) {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  function text(field: string, max: number) {
    const raw = input[field];
    if (typeof raw !== 'string') invalid(field, 'Введите текст');
    const value = raw.trim();
    if (value.length < 1 || value.length > max) invalid(field, `От 1 до ${max} символов`);
    return value;
  }
  const code = validateCode(text('code', 64));
  const name = text('name', 100);
  const description = text('description', 2000);
  const durationMinutes = input['durationMinutes'];
  if (
    typeof durationMinutes !== 'number' ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480 ||
    durationMinutes % 5 !== 0
  ) {
    invalid('durationMinutes', 'Длительность: целое число от 5 до 480 минут с шагом 5');
  }
  return { code, name, description, durationMinutes };
}
