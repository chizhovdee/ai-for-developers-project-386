import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, test } from 'vitest';
import {
  createMeetingType,
  getHealth,
  getMeetingTypeByCode,
  getAvailability,
  listMeetingTypes,
} from '../packages/api-client/src/generated';
import { startProduction } from './helpers/production';
import { insertBooking } from './helpers/bookings';

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-http-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const servers: Awaited<ReturnType<typeof startProduction>>[] = [];
  onTestFinished(async () => {
    await Promise.all(servers.map((server) => server.stop()));
    await rm(directory, { recursive: true, force: true });
  });
  async function start(now?: string) {
    const server = await startProduction(databasePath, now);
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

test('availability uses one server instant, a five-minute grid and the owner calendar window', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start('2026-12-31T06:00:00.000Z');
  const { data: type } = await createMeetingType({
    baseUrl,
    body: { code: 'calendar', name: 'Разговор', description: 'Вопросы', durationMinutes: 30 },
    throwOnError: true,
  });
  const response = await fetch(`${baseUrl}/api/meeting-types/${type.id}/availability`);
  expect(response.status).toBe(200);
  const availability = await response.json();
  expect(availability).toMatchObject({
    serverNow: '2026-12-31T06:00:00.000Z',
    ownerTimeZone: 'Europe/Moscow',
    windowStartDate: '2026-12-31',
    windowEndDate: '2027-01-13',
  });
  expect(availability.slots[0]).toEqual({
    startsAt: '2026-12-31T06:05:00.000Z',
    endsAt: '2026-12-31T06:35:00.000Z',
  });
  expect(availability.slots.at(-1)).toEqual({
    startsAt: '2027-01-13T14:30:00.000Z',
    endsAt: '2027-01-13T15:00:00.000Z',
  });
  expect(availability.slots).toHaveLength(1029);
});

test('real persisted bookings block all types, cancelled bookings do not, and deletion does not free time', async () => {
  const { start, databasePath } = await fixture();
  const server = await start('2026-12-28T05:00:00.000Z');
  const baseUrl = server.address;
  for (const [code, durationMinutes] of [
    ['short', 5],
    ['long', 60],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: 'Разговор', description: 'Вопросы' },
      throwOnError: true,
    });
  }
  insertBooking(databasePath, 2, '2026-12-28T07:00:00.000Z', '2026-12-28T08:00:00.000Z');
  insertBooking(
    databasePath,
    2,
    '2026-12-28T08:00:00.000Z',
    '2026-12-28T09:00:00.000Z',
    'cancelled',
  );
  const db = new DatabaseSync(databasePath);
  db.prepare('UPDATE meeting_types SET deleted = 1 WHERE id = 2').run();
  db.close();
  await server.stop();
  const restarted = await start('2026-12-28T05:00:00.000Z');
  const { data } = await getAvailability({
    baseUrl: restarted.address,
    path: { id: 1 },
    throwOnError: true,
  });
  expect(data.slots).toContainEqual({
    startsAt: '2026-12-28T06:55:00.000Z',
    endsAt: '2026-12-28T07:00:00.000Z',
  });
  expect(data.slots).toContainEqual({
    startsAt: '2026-12-28T08:00:00.000Z',
    endsAt: '2026-12-28T08:05:00.000Z',
  });
  expect(
    data.slots.filter(
      (slot) =>
        slot.startsAt >= '2026-12-28T07:00:00.000Z' && slot.startsAt < '2026-12-28T08:00:00.000Z',
    ),
  ).toEqual([]);
  const deleted = await getAvailability({ baseUrl: restarted.address, path: { id: 2 } });
  expect(deleted.response?.status).toBe(404);
  expect(deleted.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  const deletedByCode = await getMeetingTypeByCode({
    baseUrl: restarted.address,
    path: { code: 'long' },
  });
  expect(deletedByCode.response?.status).toBe(404);
  expect(deletedByCode.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  expect(
    (await listMeetingTypes({ baseUrl: restarted.address, throwOnError: true })).data.items,
  ).toHaveLength(1);
});

test('availability boundaries keep fourteen calendar dates, weekends and every duration on the same grid', async () => {
  const { start } = await fixture();
  for (const [now, durationMinutes, firstDate, lastDate, firstStart, firstEnd] of [
    [
      '2026-12-24T14:54:59.999Z',
      5,
      '2026-12-24',
      '2027-01-06',
      '2026-12-24T14:55:00.000Z',
      '2026-12-24T15:00:00.000Z',
    ],
    [
      '2026-12-24T14:55:00.000Z',
      5,
      '2026-12-24',
      '2027-01-06',
      '2026-12-25T06:00:00.000Z',
      '2026-12-25T06:05:00.000Z',
    ],
    [
      '2026-12-25T14:59:59.999Z',
      5,
      '2026-12-25',
      '2027-01-07',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:05:00.000Z',
    ],
    [
      '2026-12-25T15:00:00.000Z',
      480,
      '2026-12-26',
      '2027-01-08',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T14:00:00.000Z',
    ],
    [
      '2026-12-26T14:59:59.999Z',
      30,
      '2026-12-26',
      '2027-01-08',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:30:00.000Z',
    ],
    [
      '2026-12-26T15:00:00.000Z',
      30,
      '2026-12-27',
      '2027-01-09',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:30:00.000Z',
    ],
    [
      '2026-12-28T05:59:59.999Z',
      5,
      '2026-12-28',
      '2027-01-10',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:05:00.000Z',
    ],
    [
      '2026-12-28T06:00:00.000Z',
      480,
      '2026-12-28',
      '2027-01-10',
      '2026-12-28T06:05:00.000Z',
      '2026-12-28T14:05:00.000Z',
    ],
    [
      '2027-01-31T15:00:00.000Z',
      30,
      '2027-02-01',
      '2027-02-14',
      '2027-02-01T06:00:00.000Z',
      '2027-02-01T06:30:00.000Z',
    ],
  ] as const) {
    const server = await start(now);
    const baseUrl = server.address;
    const { data: type } = await createMeetingType({
      baseUrl,
      body: {
        code: `type-${Date.parse(now)}-${durationMinutes}`,
        durationMinutes,
        name: 'Разговор',
        description: 'Вопросы',
      },
      throwOnError: true,
    });
    const { data } = await getAvailability({ baseUrl, path: { id: type.id }, throwOnError: true });
    expect([data.windowStartDate, data.windowEndDate]).toEqual([firstDate, lastDate]);
    expect(data.serverNow).toBe(now);
    expect(data.slots[0]).toEqual({ startsAt: firstStart, endsAt: firstEnd });
    expect(data.slots.at(-1)?.endsAt.slice(11)).toBe('15:00:00.000Z');
    expect(data.slots.map((slot) => slot.startsAt)).toEqual(
      data.slots.map((slot) => slot.startsAt).sort(),
    );
    await server.stop();
  }
});

test('upgrading a version-one database preserves public types and enables persisted availability', async () => {
  const { start, databasePath } = await fixture();
  const old = new DatabaseSync(databasePath);
  try {
    old.exec(
      await readFile(
        new URL('../apps/backend/migrations/001-meeting-types.sql', import.meta.url),
        'utf8',
      ),
    );
    old.exec(
      'CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY) STRICT; INSERT INTO schema_migrations VALUES (1)',
    );
    old
      .prepare(
        'INSERT INTO meeting_types (id, code, name, description, durationMinutes) VALUES (?, ?, ?, ?, ?)',
      )
      .run(7, 'existing', 'Разговор', 'Сохранённое описание', 30);
  } finally {
    old.close();
  }
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  const existing = await getMeetingTypeByCode({
    baseUrl,
    path: { code: 'existing' },
    throwOnError: true,
  });
  expect(existing.data).toEqual({
    id: 7,
    code: 'existing',
    name: 'Разговор',
    description: 'Сохранённое описание',
    durationMinutes: 30,
  });
  insertBooking(databasePath, 7, '2026-12-28T06:00:00.000Z', '2026-12-28T06:30:00.000Z');
  const available = await getAvailability({ baseUrl, path: { id: 7 }, throwOnError: true });
  expect(available.data.slots[0]).toEqual({
    startsAt: '2026-12-28T06:30:00.000Z',
    endsAt: '2026-12-28T07:00:00.000Z',
  });
});

test('partial overlaps and containment are excluded, adjacency is allowed; a fully occupied window stays empty', async () => {
  const { start, databasePath } = await fixture();
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  await createMeetingType({
    baseUrl,
    body: { code: 'overlap', durationMinutes: 30, name: 'Разговор', description: 'Вопросы' },
    throwOnError: true,
  });
  for (const [code, durationMinutes] of [
    ['hour', 60],
    ['seven-hours', 420],
    ['eight-hours', 480],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: 'Занятость', description: 'Вымышленные встречи' },
      throwOnError: true,
    });
  }
  insertBooking(databasePath, 2, '2026-12-28T07:00:00.000Z', '2026-12-28T08:00:00.000Z');
  let result = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(
    result.data.slots
      .filter((slot) => slot.startsAt < '2026-12-28T08:05:00.000Z')
      .map((slot) => slot.startsAt),
  ).toEqual([
    '2026-12-28T06:00:00.000Z',
    '2026-12-28T06:05:00.000Z',
    '2026-12-28T06:10:00.000Z',
    '2026-12-28T06:15:00.000Z',
    '2026-12-28T06:20:00.000Z',
    '2026-12-28T06:25:00.000Z',
    '2026-12-28T06:30:00.000Z',
    '2026-12-28T08:00:00.000Z',
  ]);
  const { data: longType } = await createMeetingType({
    baseUrl,
    body: {
      code: 'long-candidate',
      durationMinutes: 480,
      name: 'Разговор',
      description: 'Вопросы',
    },
    throwOnError: true,
  });
  const longAvailability = await getAvailability({
    baseUrl,
    path: { id: longType.id },
    throwOnError: true,
  });
  // Every eight-hour candidate on Monday contains at least part of the one-hour meeting.
  expect(longAvailability.data.slots[0]).toEqual({
    startsAt: '2026-12-29T06:00:00.000Z',
    endsAt: '2026-12-29T14:00:00.000Z',
  });
  // Fill the working days independently, using valid adjacent meetings, not a future booking API.
  insertBooking(databasePath, 2, '2026-12-28T06:00:00.000Z', '2026-12-28T07:00:00.000Z');
  insertBooking(databasePath, 3, '2026-12-28T08:00:00.000Z', '2026-12-28T15:00:00.000Z');
  for (const day of [
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-04',
    '2027-01-05',
    '2027-01-06',
    '2027-01-07',
    '2027-01-08',
  ]) {
    insertBooking(databasePath, 4, `${day}T06:00:00.000Z`, `${day}T14:00:00.000Z`);
    insertBooking(databasePath, 2, `${day}T14:00:00.000Z`, `${day}T15:00:00.000Z`);
  }
  result = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(result.data).toMatchObject({
    windowStartDate: '2026-12-28',
    windowEndDate: '2027-01-10',
    slots: [],
  });
});

test('availability validates ids and reports missing types using the HTTP error contract', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start();
  for (const id of ['0', '-1', '1.5', 'abc', '9007199254740992']) {
    const response = await fetch(`${baseUrl}/api/meeting-types/${id}/availability`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Некорректный id типа встречи',
    });
  }
  const missing = await getAvailability({ baseUrl, path: { id: 100 } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error).toEqual({
    code: 'MEETING_TYPE_NOT_FOUND',
    message: 'Тип встречи не найден',
  });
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
