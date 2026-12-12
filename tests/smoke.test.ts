import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, test } from 'vitest';
import {
  createMeetingType,
  getHealth,
  getMeetingTypeByCode,
  listMeetingTypes,
} from '../packages/api-client/src/generated';
import { startProduction } from './helpers/production';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-http-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const servers: Awaited<ReturnType<typeof startProduction>>[] = [];
  onTestFinished(async () => {
    await Promise.all(servers.map((server) => server.stop()));
    await rm(directory, { recursive: true, force: true });
  });
  async function start() {
    const server = await startProduction(databasePath);
    servers.push(server);
    return server;
  }
  return { start, databasePath };
}

test('production monolith starts and serves the API and frontend', async () => {
  const { start } = await fixture();
  const { address } = await start();
  const health = await getHealth({ baseUrl: address, throwOnError: true });
  expect(health.response.status).toBe(200);
  expect(health.data).toEqual({ status: 'ok' });

  const page = await fetch(address);
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toContain('text/html');
  const html = await page.text();
  expect(html).toContain('<div id="root"></div>');
  expect(html).toContain('<title>Запись на звонок</title>');
  const assets = [html.match(/src="([^"]+\.js)"/)?.[1], html.match(/href="([^"]+\.css)"/)?.[1]];
  for (const asset of assets) {
    if (!asset) throw new Error('Production HTML is missing a JavaScript or CSS asset');
    const response = await fetch(new URL(asset, address));
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBeGreaterThan(0);
  }
  for (const url of ['/book', '/owner', '/owner/types', '/book/intro-call']) {
    const response = await fetch(new URL(url, address));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe(html);
  }
});

test('owner creates a type, guests read it, and restart preserves the same id and order', async () => {
  const { start } = await fixture();
  const server = await start();
  const url = `${server.address}/api/meeting-types`;
  expect(await (await fetch(url)).json()).toEqual({ items: [] });
  const input = {
    code: ' intro-call ',
    name: ' Знакомство ',
    description: ' Первый звонок ',
    durationMinutes: 30,
  };
  const created = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  expect(created.status).toBe(201);
  const type = await created.json();
  expect(type).toEqual({
    id: 1,
    code: 'intro-call',
    name: 'Знакомство',
    description: 'Первый звонок',
    durationMinutes: 30,
  });
  expect(await (await fetch(`${url}/by-code/intro-call`)).json()).toEqual(type);
  const second = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...input, code: 'second', durationMinutes: 5 }),
  });
  expect(second.status).toBe(201);
  const other = await second.json();
  expect(other.id).toBe(2);
  await server.stop();
  const restarted = await start();
  expect(await (await fetch(`${restarted.address}/api/meeting-types`)).json()).toEqual({
    items: [type, other],
  });
  expect(
    await (await fetch(`${restarted.address}/api/meeting-types/by-code/intro-call`)).json(),
  ).toEqual(type);
});

test('HTTP/SDK rejects invalid fields and duplicate codes without losing types or leaking SQL', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start();
  const body = { code: 'review', name: 'Разговор', description: 'Вопросы', durationMinutes: 30 };
  expect((await createMeetingType({ baseUrl, body, throwOnError: true })).response.status).toBe(
    201,
  );
  const duplicate = await createMeetingType({ baseUrl, body });
  expect(duplicate.response?.status).toBe(409);
  expect(duplicate.error).toEqual({
    code: 'MEETING_TYPE_CODE_TAKEN',
    message: 'Этот код уже занят',
    fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
  });
  for (const [field, values] of [
    ['code', ['', 'A', '-a', 'a-', 'a--b', 'а', 'a'.repeat(65)]],
    ['name', ['', '  ', 'a'.repeat(101), 5, null]],
    ['description', ['', ' ', 'a'.repeat(2001), false]],
    ['durationMinutes', [0, 4, 6, 481, 15.5, '30', null]],
  ] as const) {
    for (const value of values) {
      const response = await fetch(`${baseUrl}/api/meeting-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, [field]: value }),
      });
      expect(response.status, `${field}=${value}`).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        fieldErrors: [{ field, message: expect.any(String) }],
      });
    }
  }
  const missing = await getMeetingTypeByCode({ baseUrl, path: { code: 'unknown' } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error).toEqual({
    code: 'MEETING_TYPE_NOT_FOUND',
    message: 'Тип встречи не найден',
  });
  const invalidCode = await getMeetingTypeByCode({ baseUrl, path: { code: 'A--b' } });
  expect(invalidCode.response?.status).toBe(400);
  const listed = await listMeetingTypes({ baseUrl, throwOnError: true });
  expect(listed.data.items).toHaveLength(1);
});

test('two production processes share code uniqueness; a held database lock is technical, then retry succeeds', async () => {
  const { start, databasePath } = await fixture();
  const first = await start();
  const second = await start();
  const body = { code: 'shared', name: 'Разговор', description: 'Вопросы', durationMinutes: 480 };
  const results = await Promise.all(
    [first, second].map((server) => createMeetingType({ baseUrl: server.address, body })),
  );
  expect(results.map((result) => result.response?.status).sort()).toEqual([201, 409]);
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('BEGIN IMMEDIATE');
    const locked = await createMeetingType({
      baseUrl: first.address,
      body: { ...body, code: 'retry' },
    });
    expect(locked.response?.status).toBe(503);
    expect(locked.error).toEqual({
      code: 'STORAGE_BUSY',
      message: 'Хранилище занято. Повторите запрос',
    });
    db.exec('ROLLBACK');
    expect(
      (
        await createMeetingType({
          baseUrl: second.address,
          body: { ...body, code: 'retry' },
          throwOnError: true,
        })
      ).response.status,
    ).toBe(201);
    expect(
      (await listMeetingTypes({ baseUrl: first.address, throwOnError: true })).data.items,
    ).toHaveLength(2);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

test('malformed bodies return safe contract errors; migration failure never announces readiness', async () => {
  const { start, databasePath } = await fixture();
  const { address: baseUrl } = await start();
  for (const body of ['{', 'null', '[]', '{}']) {
    const result = await fetch(`${baseUrl}/api/meeting-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
    });
  }
  const db = new DatabaseSync(databasePath);
  db.exec('DROP TABLE schema_migrations');
  db.close();
  await expect(start()).rejects.toThrow('Server exited before readiness');
});
