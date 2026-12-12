// @vitest-environment jsdom

import { MantineProvider } from '@mantine/core';
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { routeTree } from './App';

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
    })),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ items: [] })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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
  expect(screen.getByRole('link', { name: 'Посмотреть типы встреч' }).getAttribute('href')).toBe(
    '/book',
  );
  expect(
    screen.getByText('Календарь доступен; подтверждение записи пока недоступно'),
  ).toBeDefined();
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Выберите тип встречи',
    'Выберите свободное время',
    'Запишитесь на звонок',
  ]);
});

test('по адресу записи гость видит пустой список без формы и может вернуться на главную', async () => {
  renderApp('/book');

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Типы встреч');
  expect(screen.getByRole('link', { name: 'На главную' }).getAttribute('href')).toBe('/');
  expect(document.querySelector('form')).toBeNull();
  expect(await screen.findByText('Типов встреч пока нет')).toBeDefined();
});

test('ссылки переключают страницы на клиенте, сохраняя общий layout', async () => {
  const history = renderApp();
  const bookingLink = await screen.findByRole('link', { name: 'Посмотреть типы встреч' });
  const header = screen.getByRole('banner');

  fireEvent.click(bookingLink);

  await screen.findByRole('heading', { name: 'Типы встреч' });
  expect(history.location.pathname).toBe('/book');
  expect(screen.getByRole('banner')).toBe(header);

  fireEvent.click(screen.getByRole('link', { name: 'На главную' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
  expect(screen.getByRole('banner')).toBe(header);
});

test('кнопки назад и вперёд восстанавливают страницу из истории', async () => {
  const history = renderApp();
  fireEvent.click(await screen.findByRole('link', { name: 'Посмотреть типы встреч' }));
  await screen.findByRole('heading', { name: 'Типы встреч' });

  history.back();
  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  await waitFor(() => expect(history.location.pathname).toBe('/'));

  history.forward();
  await screen.findByRole('heading', { name: 'Типы встреч' });
  await waitFor(() => expect(history.location.pathname).toBe('/book'));
});

test('ссылка бренда возвращает на главную на стороне клиента', async () => {
  const history = renderApp('/book');
  await screen.findByRole('heading', { name: 'Типы встреч' });
  fireEvent.click(screen.getByRole('link', { name: 'Запись на звонок' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
});

for (const location of ['/book', '/owner/types']) {
  test(`${location}: загрузка, ошибка и пустой ответ различимы; повтор доступен`, async () => {
    let respond!: (response: Response) => void;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            respond = resolve;
          }),
      ),
    );
    renderApp(location);
    await screen.findByText('Загружаем типы встреч…');
    expect(screen.queryByText('Типов встреч пока нет')).toBeNull();
    await waitFor(() => expect(respond).toBeDefined());
    respond(
      Response.json(
        { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' },
        { status: 503 },
      ),
    );
    await screen.findByText('Не удалось загрузить типы встреч');
    expect(screen.queryByText('Типов встреч пока нет')).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ items: [] })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('Типов встреч пока нет');
    expect(Boolean(screen.queryByRole('button', { name: 'Создать тип встречи' }))).toBe(
      location === '/owner/types',
    );
  });
}

test('ошибка занятого кода сохраняет черновик; отмена сбрасывает, успех закрывает и обновляет список', async () => {
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Создать тип встречи' }));
  const dialog = within(await screen.findByRole('dialog'));
  for (const [label, value] of [
    ['Публичный код', 'review'],
    ['Название', 'Разговор'],
    ['Описание', 'Вопросы'],
    ['Длительность, минуты', '30'],
  ])
    fireEvent.change(dialog.getByLabelText(label!), { target: { value } });
  let respond!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    ),
  );
  fireEvent.click(dialog.getByRole('button', { name: /^Создать$/ }));
  expect(dialog.getByRole('button', { name: 'Создаём…' }).hasAttribute('disabled')).toBe(true);
  await waitFor(() => expect(respond).toBeDefined());
  respond(
    Response.json(
      {
        code: 'MEETING_TYPE_CODE_TAKEN',
        message: 'Этот код уже занят',
        fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
      },
      { status: 409 },
    ),
  );
  await dialog.findByRole('alert');
  expect((dialog.getByLabelText('Публичный код') as HTMLInputElement).value).toBe('review');
  expect((dialog.getByLabelText('Название') as HTMLInputElement).value).toBe('Разговор');
  expect(dialog.getByLabelText('Публичный код').getAttribute('aria-invalid')).toBe('true');
  fireEvent.click(dialog.getByRole('button', { name: 'Отмена' }));
  fireEvent.click(screen.getByRole('button', { name: 'Создать тип встречи' }));
  const fresh = within(await screen.findByRole('dialog'));
  expect((fresh.getByLabelText('Публичный код') as HTMLInputElement).value).toBe('');
  expect((fresh.getByLabelText('Длительность, минуты') as HTMLInputElement).value).toBe('');
  const item = {
    id: 1,
    code: 'intro-call',
    name: 'Знакомство',
    description: 'Первый звонок',
    durationMinutes: 30,
  };
  for (const [label, value] of [
    ['Публичный код', 'intro-call'],
    ['Название', 'Знакомство'],
    ['Описание', 'Первый звонок'],
    ['Длительность, минуты', '30'],
  ]) {
    fireEvent.change(fresh.getByLabelText(label!), { target: { value } });
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) =>
      Response.json(request.method === 'POST' ? item : { items: [item] }, {
        status: request.method === 'POST' ? 201 : 200,
      }),
    ),
  );
  fireEvent.click(fresh.getByRole('button', { name: /^Создать$/ }));
  await screen.findByRole('heading', { name: 'Знакомство' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('link', { name: /\/book\/intro-call/ }).getAttribute('href')).toBe(
    '/book/intro-call',
  );
});

test('неизвестный код не подменяется типом и даёт переход к списку', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        {
          code: 'MEETING_TYPE_NOT_FOUND',
          message: 'Тип встречи не найден',
        },
        { status: 404 },
      ),
    ),
  );
  renderApp('/book/unknown');
  await screen.findByRole('heading', { name: 'Тип встречи не найден' });
  expect(screen.getByRole('link', { name: 'Все типы встреч' }).getAttribute('href')).toBe('/book');
  expect(screen.queryByText('Выбор времени и бронирование пока недоступны')).toBeNull();
});
