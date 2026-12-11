// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { App } from './App';

beforeEach(() => {
  window.history.replaceState(null, '', '/');
});

afterEach(cleanup);

test('гость видит объяснение записи и переход к ней', () => {
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Запись на звонок');
  expect(screen.getByRole('link', { name: 'Записаться на звонок' }).getAttribute('href')).toBe(
    '/book',
  );
  expect(screen.getByText('Запись пока недоступна')).toBeDefined();
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Выберите тип встречи',
    'Выберите свободное время',
    'Запишитесь на звонок',
  ]);
});

test('по адресу записи гость видит заглушку без формы и может вернуться на главную', () => {
  window.history.replaceState(null, '', '/book');
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Запись на звонок скоро появится',
  );
  expect(screen.getByRole('link', { name: 'На главную' }).getAttribute('href')).toBe('/');
  expect(document.querySelector('form')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Записаться на звонок' })).toBeNull();
});
