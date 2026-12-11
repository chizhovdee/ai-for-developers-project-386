# Инструкции для работы с репозиторием

## Команды и проверки

- Запускайте задачи из корня репозитория через `mise`; в корневом `package.json` нет scripts.
  Версии инструментов и связи между задачами заданы в `mise.toml`.
- `mise run setup` устанавливает зависимости с `--frozen-lockfile --ignore-scripts` и
  Git-хуки, если `CI` не равно `true`. Установка инструментов также вызывает setup
  через хук mise `postinstall`.
- Общая проверка — `mise run check`. Сохраняйте порядок:
  линтеры → проверка форматирования → актуальность генерации → типы → сборка/тесты.
  Задачи `typecheck`, `build` и `test` перегенерируют файлы; их запуск до `generated:check`
  может скрыть устаревшие или вручную изменённые результаты генерации.
- `mise run generated:check` сравнивает файлы со свежей генерацией во временном каталоге,
  не перезаписывая рабочие файлы. После намеренного изменения контракта — `mise run generate`.
- `mise run test` собирает оба приложения перед тестами. Сейчас есть один HTTP smoke test,
  а не браузерный/UI-тест: он запускает `apps/backend/dist/server.js` в production-режиме
  на порту `0`, вызывает API через SDK и загружает HTML/JS/CSS. Dev-серверы не нужны.
  Определение готовности зависит от JSON-строки лога `Server listening at ...`.
- Git-хуки проверяют всё рабочее дерево, а не только staged-файлы; ничего не исправляют
  и не добавляют в индекс.

## API и границы приложений

- Редактируйте контракт API в `packages/api-contract/main.tsp`, затем перегенерируйте
  и включайте в изменения `packages/api-contract/generated/openapi.json`
  и `packages/api-client/src/generated/`. Эти файлы принадлежат генератору, исключены
  из линтера/форматтера и не редактируются вручную.
- Генерация контракта создаёт SDK, а не реализацию backend-маршрутов. При изменении
  поведения API отдельно обновляйте `apps/backend/src/app.ts`.
- `@calendar/api-client` напрямую экспортирует сгенерированные исходники TypeScript;
  отдельной сборки библиотеки нет. Frontend использует его как workspace-зависимость.
- В production это один монолит: `apps/backend/src/server.ts` раздаёт
  `apps/frontend/dist` только при `NODE_ENV=production`. В разработке frontend
  проксирует `/api` на backend.
- `mise daemons start frontend` также запускает backend; процессы продолжают работать
  до остановки командой `mise daemons stop frontend backend`.
- Локальные переопределения окружения задавайте в `mise.local.toml`. Backend читает
  окружение процесса; отдельная загрузка корневого `.env` не настроена.

## Ограничения конфигурации

- Оставляйте `.github/workflows/hexlet-check.yml` и `.github/workflows/README.md` без изменений.
  CI проекта изменяйте в `quality.yml`; проверка workflow линтером охватывает только этот файл.
- Корневой `tsconfig.json` охватывает тесты, скрипты и конфиг Vitest, а не все workspace-пакеты.
  Сохраняйте стандартное имя для обнаружения редактором; типы пакетов проверяются отдельно.
- Сценарий бронирования в `README.md` — целевая спецификация, а не реализованное поведение.

## Коммиты

- Оформляйте сообщения коммитов по Conventional Commits: `<type>[optional scope][!]: <описание>`.
  Например: `feat(booking): добавить выбор времени`, `fix(api): исправить ответ health`,
  `docs: обновить инструкции`. Scope необязателен; несовместимые изменения отмечайте
  `!` перед двоеточием или отдельным футером `BREAKING CHANGE: <описание>`.

## Agent skills

### Issue tracker

Задачи и спецификации ведутся в GitHub Issues. Перед работой с ними читайте `docs/agents/issue-tracker.md`.

### Triage labels

Используются пять стандартных triage-меток. Перед triage читайте `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` и `docs/adr/` в корне. Перед исследованием предметной области читайте `docs/agents/domain.md`.
