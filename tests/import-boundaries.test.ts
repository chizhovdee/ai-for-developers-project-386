import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

const projectRoot = path.resolve(import.meta.dirname, '..');
const oxlint = path.join(projectRoot, 'node_modules/.bin/oxlint');

async function createFixture(files: Record<string, string>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'import-boundaries-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const config = JSON.parse(
    await readFile(path.join(projectRoot, '.oxlintrc.json'), 'utf8'),
  ) as Record<string, unknown> & { $schema?: string };
  delete config.$schema;
  await writeFile(path.join(directory, '.oxlintrc.json'), JSON.stringify(config, null, 2));

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(directory, relativePath);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, contents);
  }

  return directory;
}

function lint(directory: string, files: string[]) {
  const result = spawnSync(oxlint, ['--config', '.oxlintrc.json', '--deny-warnings', ...files], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 30_000,
  });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

test('import boundaries reject documented architecture violations', async () => {
  const directory = await createFixture({
    'apps/backend/src/domain/violation.ts': [
      "import { openStorage } from '../storage/connection.js';",
      'export const violation = openStorage;',
    ].join('\n'),
    'apps/backend/src/repositories/violation.ts': [
      "import { router } from '../http/bookings.js';",
      'export const violation = router;',
    ].join('\n'),
    'apps/backend/src/services/violation.ts': [
      "import { router } from '../http/bookings.js';",
      'export const violation = router;',
    ].join('\n'),
    'apps/backend/src/storage/violation.ts': [
      "import { confirmBooking } from '../services/bookings.js';",
      'export const violation = confirmBooking;',
    ].join('\n'),
    'apps/backend/src/http/violation.ts': [
      "import { findById } from '../repositories/meeting-types.js';",
      'export const violation = findById;',
    ].join('\n'),
    'apps/backend/src/http/violation-storage.ts': [
      "import { openStorage } from '../storage/connection.js';",
      'export const violation = openStorage;',
    ].join('\n'),
    'apps/frontend/src/api/violation.ts': [
      "import { LandingPage } from '../pages/LandingPage';",
      'export const violation = LandingPage;',
    ].join('\n'),
    'apps/frontend/src/components/violation.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const violation = BookingDetails;',
    ].join('\n'),
    'apps/frontend/src/features/public-booking/violation.ts': [
      "import { LandingPage } from '../../pages/LandingPage';",
      'export const violation = LandingPage;',
    ].join('\n'),
    'apps/frontend/src/helpers/violation.ts': [
      "import { useState } from 'react';",
      'export const violation = useState;',
    ].join('\n'),
    'apps/frontend/src/hooks/violation.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const violation = BookingDetails;',
    ].join('\n'),
    'apps/frontend/src/pages/violation.ts': [
      "import { apiFailure } from '../api/client';",
      'export const violation = apiFailure;',
    ].join('\n'),
  });

  const result = lint(directory, [
    'apps/backend/src/domain/violation.ts',
    'apps/backend/src/repositories/violation.ts',
    'apps/backend/src/services/violation.ts',
    'apps/backend/src/storage/violation.ts',
    'apps/backend/src/http/violation.ts',
    'apps/backend/src/http/violation-storage.ts',
    'apps/frontend/src/api/violation.ts',
    'apps/frontend/src/components/violation.ts',
    'apps/frontend/src/features/public-booking/violation.ts',
    'apps/frontend/src/helpers/violation.ts',
    'apps/frontend/src/hooks/violation.ts',
    'apps/frontend/src/pages/violation.ts',
  ]);

  expect(result.status).toBe(1);
  expect(result.output).toContain('apps/backend/src/domain/violation.ts');
  expect(result.output).toContain('domain не зависит от services/repositories/storage/http');
  expect(result.output).toContain('apps/backend/src/repositories/violation.ts');
  expect(result.output).toContain('repositories не вызывают services/http');
  expect(result.output).toContain('apps/backend/src/services/violation.ts');
  expect(result.output).toContain('services не зависят от http');
  expect(result.output).toContain('apps/backend/src/storage/violation.ts');
  expect(result.output).toContain('storage не зависит от services/repositories/http');
  expect(result.output).toContain('apps/backend/src/http/violation.ts');
  expect(result.output).toContain('http-адаптер вызывает service, а не repositories');
  expect(result.output).toContain('apps/backend/src/http/violation-storage.ts');
  expect(result.output).toContain('http-адаптер не управляет storage connection/transaction');
  expect(result.output).toContain('apps/frontend/src/api/violation.ts');
  expect(result.output).toContain('apps/frontend/src/components/violation.ts');
  expect(result.output).toContain('Нижний модуль не импортирует pages/features');
  expect(result.output).toContain('apps/frontend/src/features/public-booking/violation.ts');
  expect(result.output).toContain('feature не импортирует page');
  expect(result.output).toContain('apps/frontend/src/helpers/violation.ts');
  expect(result.output).toContain('helpers — расчёты без React');
  expect(result.output).toContain('apps/frontend/src/hooks/violation.ts');
  expect(result.output).toContain('apps/frontend/src/pages/violation.ts');
  expect(result.output).toContain('page не разбирает HTTP-статусы/доменные коды');
});

test('import boundaries allow composition, feature reuse and SDK types in helpers', async () => {
  const directory = await createFixture({
    'apps/backend/src/http/valid.ts': [
      "import { confirmBooking } from '../services/bookings.js';",
      'export const valid = confirmBooking;',
    ].join('\n'),
    'apps/frontend/src/features/public-booking/valid.ts': [
      "import { availabilityOptions } from '../../api/queries';",
      'export const valid = availabilityOptions;',
    ].join('\n'),
    'apps/frontend/src/helpers/valid.ts': [
      "import type { Slot } from '@calendar/api-client';",
      'export type Valid = Slot;',
    ].join('\n'),
    'apps/frontend/src/pages/valid.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const valid = BookingDetails;',
    ].join('\n'),
  });

  const result = lint(directory, [
    'apps/backend/src/http/valid.ts',
    'apps/frontend/src/features/public-booking/valid.ts',
    'apps/frontend/src/helpers/valid.ts',
    'apps/frontend/src/pages/valid.ts',
  ]);

  expect(result.output).not.toContain('no-restricted-imports');
  expect(result.status).toBe(0);
});
