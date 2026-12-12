import path from 'node:path';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { defaultDatabasePath, openStorage } from './storage.js';
import { ApiFailure, validateCode, validateMeetingType } from './meeting-types.js';

export async function buildApp({ serveFrontend = false, databasePath = defaultDatabasePath } = {}) {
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
    const details = error as { errcode?: number; statusCode?: number };
    if (details.errcode === 2067) {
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
  app.get('/api/meeting-types', async () => ({
    items: db.prepare('SELECT * FROM meeting_types ORDER BY id').all(),
  }));
  app.post<{ Body: unknown }>('/api/meeting-types', async (request, reply) => {
    const { code, name, description, durationMinutes } = validateMeetingType(request.body);
    const result = db
      .prepare(
        'INSERT INTO meeting_types (code, name, description, durationMinutes) VALUES (?, ?, ?, ?)',
      )
      .run(code, name, description, durationMinutes);
    return reply
      .code(201)
      .send(db.prepare('SELECT * FROM meeting_types WHERE id = ?').get(result.lastInsertRowid));
  });
  app.get<{ Params: { code: string } }>('/api/meeting-types/by-code/:code', async (request) => {
    const code = validateCode(request.params.code);
    const type = db.prepare('SELECT * FROM meeting_types WHERE code = ?').get(code);
    if (!type) throw new ApiFailure(404, 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    return type;
  });

  if (serveFrontend) {
    await app.register(fastifyStatic, {
      root: path.resolve(import.meta.dirname, '../../frontend/dist'),
      cacheControl: false,
    });

    for (const route of ['/book', '/book/:code', '/owner', '/owner/types']) {
      app.get(route, async (_request, reply) => reply.sendFile('index.html'));
    }
  }

  return app;
}
