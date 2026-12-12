// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { routeTree } from './App';

afterEach(cleanup);

function renderApp(initialLocation = '/') {
  const history = createMemoryHistory({ initialEntries: [initialLocation] });
  const router = createRouter({ routeTree, history });
  render(
    <MantineProvider>
      <RouterProvider router={router} />
    </MantineProvider>,
  );

  return history;
}

test('гость видит объяснение записи и переход к ней', async () => {
  renderApp();

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Запись на звонок');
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

test('по адресу записи гость видит заглушку без формы и может вернуться на главную', async () => {
  renderApp('/book');

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
    'Запись на звонок скоро появится',
  );
  expect(screen.getByRole('link', { name: 'На главную' }).getAttribute('href')).toBe('/');
  expect(document.querySelector('form')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Записаться на звонок' })).toBeNull();
});

test('ссылки переключают страницы на клиенте, сохраняя общий layout', async () => {
  const history = renderApp();
  const bookingLink = await screen.findByRole('link', { name: 'Записаться на звонок' });
  const header = screen.getByRole('banner');

  fireEvent.click(bookingLink);

  await screen.findByRole('heading', { name: 'Запись на звонок скоро появится' });
  expect(history.location.pathname).toBe('/book');
  expect(screen.getByRole('banner')).toBe(header);

  fireEvent.click(screen.getByRole('link', { name: 'На главную' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
  expect(screen.getByRole('banner')).toBe(header);
});

test('кнопки назад и вперёд восстанавливают страницу из истории', async () => {
  const history = renderApp();
  fireEvent.click(await screen.findByRole('link', { name: 'Записаться на звонок' }));
  await screen.findByRole('heading', { name: 'Запись на звонок скоро появится' });

  history.back();
  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  await waitFor(() => expect(history.location.pathname).toBe('/'));

  history.forward();
  await screen.findByRole('heading', { name: 'Запись на звонок скоро появится' });
  await waitFor(() => expect(history.location.pathname).toBe('/book'));
});

test('ссылка бренда возвращает на главную на стороне клиента', async () => {
  const history = renderApp('/book');
  await screen.findByRole('heading', { name: 'Запись на звонок скоро появится' });
  fireEvent.click(screen.getByRole('link', { name: 'Запись на звонок' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
});
