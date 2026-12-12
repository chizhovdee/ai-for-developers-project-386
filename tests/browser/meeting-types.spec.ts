import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createMeetingType } from '../../packages/api-client/src/generated';

test('владелец создаёт тип; гость открывает публичную страницу после обновления', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const server = await startProduction(path.join(directory, 'calendar.sqlite'));
  try {
    await page.goto(`${server.address}/owner`);
    await page.getByRole('link', { name: 'Типы встреч' }).click();
    await expect(page.getByText('Типов встреч пока нет')).toBeVisible();
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новый тип встречи' });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Публичный код').fill('intro-call');
    await dialog.getByLabel('Название').fill('Знакомство');
    await dialog.getByLabel('Описание').fill('Первый разговор о проекте');
    await dialog.getByLabel('Длительность, минуты').fill('30');
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await page.getByRole('link', { name: /\/book\/intro-call/ }).click();
    await expect(page.getByRole('heading', { name: 'Знакомство', exact: true })).toBeVisible();
    await expect(page.getByText('Первый разговор о проекте')).toBeVisible();
    await expect(page.getByText('30 мин')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Знакомство', exact: true })).toBeVisible();
    await expect(
      page.getByText('Время не удерживается. Подтверждение записи пока недоступно.'),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Все типы встреч' }).click();
    await expect(page.getByRole('link', { name: 'Подробнее' })).toBeVisible();
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test('узкий экран: длинные данные помещаются, модальное окно удерживает фокус и сбрасывает черновик', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const server = await startProduction(path.join(directory, 'calendar.sqlite'));
  try {
    const code = 'a'.repeat(64);
    const name = 'Я'.repeat(100);
    await createMeetingType({
      baseUrl: server.address,
      body: { code, name, description: 'Д'.repeat(2000), durationMinutes: 480 },
      throwOnError: true,
    });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${server.address}/owner/types`);
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новый тип встречи' });
    await expect(dialog).toBeVisible();
    // Start from a known focused field and follow real keyboard navigation.
    await dialog.getByLabel('Публичный код').fill('draft');
    for (let step = 0; step < 10; step++) {
      await page.locator(':focus').press('Tab');
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      ).toBe(true);
    }
    await page.locator(':focus').press('Escape');
    await expect(dialog).not.toBeVisible();
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    await expect(dialog).toBeVisible();
    expect(await dialog.getByLabel('Публичный код').inputValue()).toBe('');
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await page.getByRole('link', { name: new RegExp(`/book/${code}`) }).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
