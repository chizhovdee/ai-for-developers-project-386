import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { defaultDatabasePath, openStorage } from './storage.js';
import {
  ApiFailure,
  deleteMeetingType,
  validateCode,
  validateMeetingType,
} from './meeting-types.js';
import { calculateAvailability } from './availability.js';
import {
  cancelBooking,
  confirmBooking,
  listBookings,
  positiveId,
  readBooking,
} from './bookings.js';

const typeColumns = 'id, code, name, description, durationMinutes';

export async function buildApp({
  serveFrontend = false,
  databasePath = defaultDatabasePath,
  clock = () => new Date(),
} = {}) {
  const app = Fastify({ logger: true });
  const db = openStorage(databasePath);
  app.addHook('onClose', async () => db.close());
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof ApiFailure) {
      return reply.code(error.status).send({
        code: error.code,
        message: error.message,
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
      });
    }
    const details = error as { errcode?: number; statusCode?: number; message?: string };
    if (details.errcode === 2067 && details.message?.includes('meeting_types.code')) {
      return reply.code(409).send({
        code: 'MEETING_TYPE_CODE_TAKEN',
        message: 'Этот код уже занят',
        fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
      });
    }
    if (details.errcode !== undefined && [5, 6].includes(details.errcode & 255)) {
      return reply
        .code(503)
        .send({ code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' });
    }
    if (details.errcode !== undefined && [8, 10, 13, 14].includes(details.errcode & 255)) {
      request.log.error(error);
      return reply
        .code(503)
        .send({ code: 'STORAGE_UNAVAILABLE', message: 'Хранилище временно недоступно' });
    }
    if (details.statusCode && details.statusCode >= 400 && details.statusCode < 500) {
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Некорректный запрос' });
    }
    request.log.error(error);
    return reply.code(500).send({ code: 'INTERNAL_ERROR', message: 'Не удалось выполнить запрос' });
  });

  app.get('/api/health', async () => ({ status: 'ok' }));
  app.get('/api/bookings', async () => listBookings(db, clock()));
  app.post<{ Body: unknown }>('/api/bookings', async (request, reply) => {
    const { status, result } = confirmBooking(db, request.body, clock);
    return reply.code(status).send(result);
  });
  app.get<{ Params: { id: string } }>('/api/bookings/:id', async (request) =>
    readBooking(db, positiveId(request.params.id), clock()),
  );
  app.post<{ Params: { id: string } }>('/api/bookings/:id/cancel', async (request) =>
    cancelBooking(db, positiveId(request.params.id), clock),
  );
  app.get<{ Params: { id: string } }>('/api/meeting-types/:id/availability', async (request) => {
    const id = Number(request.params.id);
    if (!/^[1-9]\d*$/.test(request.params.id) || !Number.isSafeInteger(id)) {
      throw new ApiFailure(400, 'VALIDATION_ERROR', 'Некорректный id типа встречи');
    }
    const type = db.prepare('SELECT * FROM meeting_types WHERE id = ?').get(id);
    if (!type) throw new ApiFailure(404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    if (type.deleted)
      throw new ApiFailure(404, 'MEETING_TYPE_UNAVAILABLE', 'Тип встречи недоступен');
    const now = clock();
    const occupied = db
      .prepare("SELECT startsAt, endsAt FROM bookings WHERE status = 'confirmed' AND endsAt > ?")
      .all(now.getTime()) as { startsAt: number; endsAt: number }[];
    return calculateAvailability(Number(type.durationMinutes), now, occupied);
  });
  app.get('/api/meeting-types', async () => ({
    items: db
      .prepare(`SELECT ${typeColumns} FROM meeting_types WHERE deleted = 0 ORDER BY id`)
      .all(),
  }));
  app.delete<{ Params: { id: string } }>('/api/meeting-types/:id', async (request, reply) => {
    deleteMeetingType(db, positiveId(request.params.id));
    return reply.code(204).send();
  });
  app.post<{ Body: unknown }>('/api/meeting-types', async (request, reply) => {
    const { code, name, description, durationMinutes } = validateMeetingType(request.body);
    const result = db
      .prepare(
        'INSERT INTO meeting_types (code, name, description, durationMinutes) VALUES (?, ?, ?, ?)',
      )
      .run(code, name, description, durationMinutes);
    return reply
      .code(201)
      .send(
        db
          .prepare(`SELECT ${typeColumns} FROM meeting_types WHERE id = ?`)
          .get(result.lastInsertRowid),
      );
  });
  app.get<{ Params: { code: string } }>('/api/meeting-types/by-code/:code', async (request) => {
    const code = validateCode(request.params.code);
    const type = db
      .prepare(`SELECT ${typeColumns}, deleted FROM meeting_types WHERE code = ?`)
      .get(code);
    if (!type) throw new ApiFailure(404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    if (type.deleted)
      throw new ApiFailure(404, 'MEETING_TYPE_UNAVAILABLE', 'Тип встречи недоступен');
    const { deleted: _deleted, ...available } = type;
    return available;
  });

  if (serveFrontend) {
    await app.register(fastifyStatic, {
      root: path.resolve(import.meta.dirname, '../../frontend/dist'),
      cacheControl: false,
    });

    for (const route of [
      '/book',
      '/book/:code',
      '/bookings/:id',
      '/owner',
      '/owner/types',
      '/owner/meetings',
    ]) {
      app.get(route, async (_request, reply) => reply.sendFile('index.html'));
    }
  }

  return app;
}
