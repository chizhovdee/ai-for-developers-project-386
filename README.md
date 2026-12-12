# Запись на звонок

[![hexlet-check](https://github.com/chizhovdee/ai-for-developers-project-386/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/chizhovdee/ai-for-developers-project-386/actions)

Мини-аналог cal.com — сервис для бронирования встреч.
Реализованы создание типов встреч владельцем (`/owner` → `/owner/types`),
публичный список `/book` и страницы `/book/{code}`. Типы хранятся в SQLite
и сохраняются после перезапуска. Главная остаётся гостевой.
Выбор времени и бронирование пока недоступны; писем и видеоссылок нет.
Это учебный проект **без авторизации и защиты доступа**, включая API владельца.
Скрытый адрес не обеспечивает приватности. Используйте только вымышленные данные.

Учебный проект Хекслета: https://ru.hexlet.io/programs/ai-for-developers
Целевой интерфейс: https://files.hexlet.app/a/2ipc5m

Текущая спецификация: [#11](https://github.com/chizhovdee/ai-for-developers-project-386/issues/11);
реализован первый срез [#12](https://github.com/chizhovdee/ai-for-developers-project-386/issues/12).
Ранние решения о главной: [docs/decisions.md](docs/decisions.md).
Термины предметной области: [GLOSSARY.md](GLOSSARY.md).

## Стек

- TypeScript `6.0.3`, Node.js `24.23.0`, pnpm `12.26.0`.
- Backend: Fastify; production-сервер также раздаёт собранный frontend.
- Frontend: React, Mantine, Vite.
- API: TypeSpec → OpenAPI 3.1 → TypeScript SDK с Fetch-клиентом.
- Проверки: Oxlint, Oxfmt, TypeScript, Vitest, Playwright Test (Chromium), jactionlint, hk.
- Хранение: встроенный `node:sqlite`, без ORM.
- Окружение, задачи и dev-процессы: mise и pitchfork.

TypeScript 6 выбран для совместимости с Compiler API, который использует
генератор SDK. Версии инструментов находятся в `mise.toml`, зависимости — в
`package.json` пакетов и общем `pnpm-lock.yaml`.

## Структура

```text
apps/
  backend/             # HTTP API и production-сервер
  frontend/            # React-приложение
packages/
  api-contract/        # исходники TypeSpec и generated/openapi.json
  api-client/          # конфиг генератора и src/generated/
scripts/               # проверка актуальности генерации
tests/                 # production HTTP/SQLite и отдельный browser runner
mise.toml              # инструменты, переменные, задачи, хуки и daemons
hk.pkl                 # Git-хуки
```

Это один монолит по развёртыванию, а не микросервисы. В production API и интерфейс
доступны с одного адреса. Два dev-сервера нужны только для разработки.

## Установка

Установите [mise](https://mise.jdx.dev/getting-started.html) версии `2026.11.3`
или новее. Git и `curl` должны быть доступны в системе. Команды рассчитаны на
macOS/Linux; CI использует Ubuntu.

```bash
git clone https://github.com/chizhovdee/ai-for-developers-project-386.git
cd ai-for-developers-project-386
mise trust mise.toml
mise install node pnpm hk pitchfork jactionlint
```

Перечисление инструментов ограничивает установку инструментами проекта, не затрагивая
другие инструменты из вашего глобального mise-конфига.

Хук mise `postinstall` вызывает `mise run setup`: устанавливает зависимости по
lockfile, проверяет `hk.pkl` и устанавливает Git-хуки для текущего репозитория.
При `CI=true` Git-хуки не устанавливаются. Глобальный Git-конфиг не меняется.

Установка зависимостей выполняется с `--frozen-lockfile --ignore-scripts`:
lockfile не обновляется, lifecycle-скрипты npm-пакетов не запускаются.
Для повторной подготовки после обновления проекта:

```bash
mise run setup
mise run browser:install
```

### Переменные окружения

Несекретные значения по умолчанию заданы в `mise.toml`:

| Переменная      | Значение                                | Назначение                   |
| --------------- | --------------------------------------- | ---------------------------- |
| `HOST`          | `127.0.0.1`                             | Адрес dev/production-сервера |
| `PORT`          | `3000`                                  | Порт backend                 |
| `FRONTEND_PORT` | `5173`                                  | Порт Vite                    |
| `DATABASE_PATH` | `<корень проекта>/data/calendar.sqlite` | Постоянный файл SQLite       |

Для локальных переопределений используйте неотслеживаемый `mise.local.toml`.
Секреты не добавляйте в отслеживаемый `mise.toml`. Файлы `.env` также исключены
из Git; отдельная загрузка корневого `.env` в backend не настроена.

## Запуск

### Разработка

```bash
mise daemons start backend frontend
mise daemons status backend frontend
mise daemons logs backend frontend
```

- Интерфейс: http://127.0.0.1:5173.
- Backend: http://127.0.0.1:3000/api/health.
- Запросы `/api` с frontend проксируются в backend.
- Старт frontend также запускает его зависимость — backend.
- Готовность daemons проверяется HTTP-запросами, процессы управляются pitchfork.

Серверы остаются запущенными после завершения команды. Остановить их:

```bash
mise daemons stop backend frontend
```

При входе в каталог серверы автоматически не запускаются. Для отладки в
переднем плане доступны `mise run dev:backend` и `mise run dev:frontend`.

### Production-сборка

```bash
mise run build
mise run start
```

Откройте http://127.0.0.1:3000. Сервер отдаёт API и файлы из
`apps/frontend/dist`; Vite dev-server для этого не нужен.
Для завершения нажмите `Ctrl+C`.

### Хранение

По умолчанию используется `./data/calendar.sqlite` относительно корня проекта,
в том числе когда pnpm запускает backend из его каталога. Для другой БД задайте
абсолютный `DATABASE_PATH` в `mise.local.toml`, например:

```toml
[env]
DATABASE_PATH = "/absolute/path/calendar.sqlite"
```

Для относительного переопределения базой служит рабочий каталог backend-процесса,
поэтому абсолютный путь предпочтительнее. Каталог создаётся автоматически.
SQL-миграции в `apps/backend/migrations/` пронумерованы, применённые версии
учитываются в БД. Они выполняются транзакционно до HTTP-готовности; ошибка
запуска не оставляет готовый сервер. Перезапуск не пересоздаёт типы.
Не удаляйте каталог данных между запусками; БД и служебные SQLite-файлы исключены
из Git. Production-развёртыванию нужны также SQL-файлы миграций.

На каждом соединении задано синхронное ожидание блокировки 250 мс.
Его истечение возвращает технический `503 STORAGE_BUSY`, а не занятый код.
Встроенный SQLite в Node 24.23.0 имеет статус Release candidate; синхронный
interface принят для учебной нагрузки, не для горизонтального масштабирования
или независимых копий БД на разных хостах.

## Контракт API и SDK

Текущие операции:

```text
GET /api/health → 200 {"status":"ok"}
GET /api/meeting-types → 200 {"items":[...]}
POST /api/meeting-types → 201 (созданный тип)
GET /api/meeting-types/by-code/{code} → 200 (тип)
```

Создание принимает `code`, `name`, `description`, `durationMinutes`; ответ добавляет
автоматический положительный integer `id`, отличный от публичного кода. Id не
переиспользуется; порядок списка — порядок создания. Код уникален, названия могут
повторяться. Текст обрезается по краям, регистр не исправляется.
Код: 1–64 строчных латинских буквы/цифры с одиночными внутренними дефисами;
название: 1–100, описание: 1–2000 символов; длительность: integer 5–480 с шагом 5.
Ошибки: `400 VALIDATION_ERROR` с `fieldErrors`, `409 MEETING_TYPE_CODE_TAKEN`,
`404 MEETING_TYPE_NOT_FOUND`, технические `503 STORAGE_BUSY/STORAGE_UNAVAILABLE`
и безопасный `500 INTERNAL_ERROR`. Внутренние пути, SQL и stack trace не выдаются.

Контракт редактируется в `packages/api-contract/main.tsp`. Затем выполните:

```bash
mise run generate
```

Команда последовательно создаёт:

1. `packages/api-contract/generated/openapi.json`.
2. `packages/api-client/src/generated/` с типами и SDK.

Сгенерированные файлы хранятся в репозитории и не редактируются вручную.
Frontend подключает SDK как workspace-пакет `@calendar/api-client`.
Генерация клиента не заменяет реализацию backend-маршрутов и её проверку.

## Проверки

Общая команда для разработки, pre-push и GitHub Actions:

```bash
mise run check
```

Она последовательно запускает:

1. Oxlint с ошибкой на предупреждениях, jactionlint для нашего workflow и проверку `hk.pkl`.
2. Oxfmt в режиме проверки без исправлений.
3. Сравнение OpenAPI/SDK со свежей генерацией во временном каталоге.
4. Проверку типов backend, frontend, SDK, конфигов и тестового кода.
5. Production-сборку и Vitest.
6. Playwright smoke в Chromium над той же production-сборкой с отдельной временной БД.

Проверка актуальности генерации выполняется до задач, обновляющих generated-файлы.
Она сравнивает содержимое и набор файлов, не исправляя рабочие копии. Временный
каталог удаляется после проверки.

HTTP smoke test запускает собранный production-сервер отдельным
процессом на свободном порту, проверяет ответ API через SDK, HTML и доступность
JavaScript/CSS-файлов и прямые production URLs. HTTP/SQLite-проверки покрывают
нормализацию, границы ввода, ошибки, уникальность, два процесса с одной БД,
блокировку/повтор, миграции и сохранность после перезапуска.
Есть таймауты и остановка дочерних процессов, включая падения.

Браузерный smoke `tests/browser/*.spec.ts` обнаруживается только Playwright,
создаёт тип через UI и открывает публичную страницу с обновлением. Собственный
backend не подменяется. Тесты используют временные файлы, не рабочую БД.
После установки/обновления Playwright явно выполните `mise run browser:install`
(Chromium и системные зависимости Linux); lifecycle-скрипты остаются отключёнными.
Диагностика падений — `test-results/`, не коммитится.

Компонентные тесты в `apps/frontend/src/App.test.tsx` проверяют содержимое
React-страниц и адреса ссылок через React Testing Library в jsdom. Они не заменяют
проверку реальных переходов, адаптивности и клавиатурного фокуса в браузере.

Отдельные команды:

| Команда                    | Действие                                        |
| -------------------------- | ----------------------------------------------- |
| `mise run lint`            | Линтеры и валидация Git-хуков                   |
| `mise run format:check`    | Проверка форматирования                         |
| `mise run format`          | Форматирование наших исходников и конфигов      |
| `mise run generated:check` | Проверка актуальности OpenAPI/SDK               |
| `mise run typecheck`       | Генерация и проверка типов                      |
| `mise run test`            | Генерация, production-сборка и все тесты Vitest |
| `mise run browser:install` | Подготовка Chromium и системных библиотек       |
| `mise run test:browser`    | Browser smoke; сначала нужна `mise run build`   |

Generated-код исключён из линтера и форматтера: за него отвечают генератор,
проверка актуальности и TypeScript. Lockfile форматирует pnpm. Служебные файлы
Хекслета `.github/workflows/hexlet-check.yml` и `.github/workflows/README.md`
не изменяются нашими инструментами. jactionlint проверяет только
`.github/workflows/quality.yml`; внешние интеграции ShellCheck/Pyflakes отключены,
чтобы набор проверок не зависел от случайно установленных в системе инструментов.

### Git-хуки

- `pre-commit`: `mise run lint` и `mise run format:check`.
- `pre-push`: `mise run check`.

Хуки не исправляют и не добавляют файлы в индекс. Быстрые проверки сейчас проверяют
всё рабочее дерево, а не снимок staged-файлов. CI выполняет те же проверки независимо
от локальных хуков, которые могут быть пропущены.

### GitHub Actions

Workflow `.github/workflows/quality.yml` запускается для pull request и push в
`main`, а также по явному `workflow_dispatch`. Он устанавливает mise `2026.11.3`,
инструменты, зависимости по lockfile через `postinstall`, явно готовит Chromium,
затем вызывает `mise run check`.

Actions закреплены полными commit SHA; проверки имеют только `contents: read`,
checkout не сохраняет credentials. Есть ограничение времени job и последовательное
выполнение запусков для одной ветки без прерывания релиза. Включение обязательного статуса проверки при слиянии
настраивается отдельно в правилах GitHub-репозитория.

Остальные сценарии бронирования будут добавлены следующими срезами.
Coverage, mutation testing и дополнительные security gates пока не включены.

## Единый цикл релиза

Всё приложение — один релиз, стратегия Release Please `simple`: версия в
`version.txt`, журнал в `CHANGELOG.md`; manifest — служебный учёт той же версии.
Workspace-пакеты отдельно не версионируются. Нет npm publication, deployment
или автоматического merge.

Начальное состояние **0.0.0 — ещё не опубликованная версия**. Граница первого
changelog — **после** `659bfa5595b076e6062477c0c8da4ffc3e18a3c0`
(локальная исходная база до #12). Старые пользовательские коммиты сохраняются
в истории, но не включаются в первый changelog. Первый `feat` после границы
предложит 0.1.0; до 1.0 breaking change повышает minor.
Нет фиктивного начального тега и постоянно закреплённого `release-as`.

1. Пишите Conventional Commits (`feat:`, `fix:`, `!` для breaking changes);
   при squash сохраняйте корректный заголовок.
2. После успешного `mise run check` на доверенном push в `main` job Release Please
   создаёт/обновляет один release PR с версией/changelog.
3. Встроенный `GITHUB_TOKEN` не гарантирует обычный последующий PR workflow.
   Поэтому release job **явно dispatch-ит `quality.yml` на release-ветке**.
   Он запускает тот же read-only check job, включая Chromium, на её HEAD.
   Dispatch не может запустить release job (она только для push main).
   Секреты и write-токен не передаются проверяемому коду.
4. Владелец проверяет зелёный обязательный статус на **актуальном SHA** release PR,
   diff версии/changelog и вручную сливает PR. Не включайте automerge.
5. Проверки push main проходят снова, затем Release Please создаёт тег `v…`
   и GitHub Release. Повторный запуск обновляет прежний PR/не дублирует релиз.
   Вручную не удаляйте служебные `autorelease:*` метки.

### Настройки и первая проверка владельцем

Эти remote-действия **не выполняются локальной установкой**:

- Settings → Actions → General: разрешить нужные actions и **Allow GitHub Actions
  to create and approve pull requests**. Если опция заблокирована организацией —
  обратиться к её владельцу, не добавлять PAT/App без согласования.
- В правилах `main` оставить обязательным статус **Lint, types, build and smoke test**
  от GitHub Actions; не заменять его release job и не разрешать обход при отсутствии CI.
  Желательно требовать актуальность ветки перед merge.
- После согласованного merge реализации в main проверить успешные check/release jobs,
  наличие ровно одного release PR, версии 0.1.0 и changelog только после границы.
- В Actions проверить отдельный dispatch Quality на release-ветке и совпадение его
  SHA с текущим head PR. Если платформа дополнительно ожидает ручное одобрение
  bot-created PR workflow — одобрить его, не ослаблять checks.
- При отсутствии dispatch: открыть лог release job. Ошибка `403` /
  `Resource not accessible by integration` означает ограничения токена/политики:
  проверить разрешения `actions: write` и создание PR. После исправления повторить
  job. Можно вручную запустить Actions → Quality → Run workflow, выбрав
  **release-ветку**, или `gh workflow run quality.yml --ref <release-ветка>`.
  Запуск на main не заменяет проверку SHA release PR.
- После ручного merge проверить GitHub Release и тег с той же версией.
  Если release job не прошла — исправить причину и повторить, не создавать второй
  PR/тег вручную. До публикации на GitHub эта удалённая часть цикла не проверена.

Документация: [Release Please Action](https://github.com/googleapis/release-please-action),
[manifest/bootstrap](https://github.com/googleapis/release-please/blob/main/docs/manifest-releaser.md),
[явные dispatch и ограничения токена](https://docs.github.com/en/actions/how-tos/writing-workflows/choosing-when-your-workflow-runs/triggering-a-workflow).

### Короткая ручная приёмка

На production-сборке проверить обычный и узкий экран, длинные название/описание/код
без горизонтального overflow, видимый клавиатурный фокус. Открыть модальное окно:
фокус внутри, Tab не выходит наружу, Escape/«Отмена»/закрытие сбрасывают черновик.
Занятый код и неверные поля сохраняют ввод; успешное создание закрывает окно.
Проверить пустой список, ошибку и повтор загрузки, неизвестный публичный код,
прямое открытие/обновление всех страниц и отсутствие обещаний работающего бронирования.

## Целевой сценарий бронирования встречи

Этот сценарий пока не реализован:

1. Владелец создает тип встречи: указывает название, длительность и описание. Дни и часы его доступности уже заданы в системе.
2. Тип встречи появляется в списке владельца с названием, длительностью и кнопками редактирования и удаления. По названию формируется публичная ссылка вида `[host]/[owner-name]/[meeting-title]`, которой владелец делится с гостем.
3. Гость открывает ссылку и видит календарь текущего месяца. Выбран текущий день, если в нем есть свободные слоты, иначе — следующий доступный день.
4. Гость выбирает свободное время и автоматически переходит к форме бронирования.
5. Гость вводит имя, почту и при желании дополнительные заметки. Кнопка **Back** возвращает к выбору даты и времени, **Confirm** подтверждает бронирование.
6. После подтверждения выбранный слот становится занятым, а забронированная встреча появляется в списке бронирований владельца с датой, временем и данными гостя.

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
