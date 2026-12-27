# Baseline и карта сценариев веб-портала

Дата подготовки: 2026-12-27.
Режим: только чтение репозитория, без запуска миграций, write-команд базы,
изменений прикладного кода, deploy, commit или push.

## 1. Scope и исходные допущения

Baseline охватывает клиентскую навигацию в React/Vite, Vercel API routing,
основные роли и tenant-контекст, а также существующие проверки проекта.
Документ не подтверждает фактическое production-поведение:
для этого нужны разрешённый production-like runtime и тестовые учётные записи.

Исходные допущения:

- приложение является SPA с внутренним `view`-state, а не URL-маршрутизацией;
- авторизация зависит от сессионного API и cookie;
- доступ к tenant определяется memberships identity;
- `systemRole: superadmin` является глобальной привилегией;
- `admin`, `editor`, `learner` определяются membership в active tenant;
- каталог тестов и попытки привязаны к tenant/testBank;
- production-окружение и реальные данные не проверялись в этом baseline;
- конкретные значения переменных окружения и секреты не считывались и не документируются.

## 2. Карта ролей

| Роль | Доступный контекст | Наблюдаемое UI-поведение |
| --- | --- | --- |
| Learner | active tenant membership `learner` | Домашняя страница, изучение, прохождение теста, результаты |
| Editor | membership `editor` в active tenant или superadmin | Learner-функции плюс редактор тестов и PDF |
| Admin | membership `admin` в tenant или superadmin | Learner-функции плюс админка; суперадминистратор также получает глобальные возможности |
| Superadmin | `systemRole` глобально | Админка и, по UI-условию App.tsx, editor/PDF и tenant selection |

В [src/App.tsx](../../src/App.tsx) доступ editor/PDF проверяется для active tenant,
если пользователь — суперадминистратор или имеет `admin/editor` membership
для этого tenant. Админка доступна суперадминистратору или любому
membership с ролью `admin`, tenant при этом не обязательно активен.

UI-роли не заменяют серверную авторизацию. Серверные handlers должны являться
последним контрольным механизмом; это ключевой объект последующего security-ревью.

## 3. Карта страниц и сценариев

### 3.1. Состояние приложения

App использует `view`:
`home`, `learn`, `setup`, `quiz`, `results`, `admin`, `editor`, `print`, `help`.
URL не меняется для этих состояний.
При старте вызывается `/api/auth/session`.

Основные ветки рендера:

1. auth ещё не проверен: `Spin`;
2. нет identity: login;
3. нет active tenant: tenant selection;
4. доступные privileged view проверяются до общей ветки tenant/catalog;
5. active tenant: загрузка каталога;
6. ошибка каталога: системное сообщение;
7. home/learn/setup/quiz/results: основной flow.

### 3.2. Сценарий входа и tenant

Последовательность:

1. пользователь вводит identifier и access key;
2. клиент вызывает `POST /api/auth/login`;
3. identity и tenants сохраняются в React state;
4. при нескольких tenants открывается/используется tenant selection;
5. `POST /api/auth/tenant` меняет active tenant;
6. при наличии catalog грузится `/api/catalog`.

Связанные файлы:
[src/pages/LoginPage.tsx](../../src/pages/LoginPage.tsx),
[src/pages/TenantSelectPage.tsx](../../src/pages/TenantSelectPage.tsx),
[src/App.tsx](../../src/App.tsx).

API:
`/api/auth/login`, `/api/auth/session`, `/api/auth/tenant`, `/api/auth/logout`.

### 3.3. Home

[src/pages/HomePage.tsx](../../src/pages/HomePage.tsx) показывает identity,
tenant controls и действия в соответствии с ролями.
Для active tenant загружается каталог и вычисляется общее число вопросов.

API:
`/api/catalog`.

### 3.4. Learn

[src/pages/LearnPage.tsx](../../src/pages/LearnPage.tsx) запускает режим изучения,
выбирает источник и запрашивает проверку ответов.

Типичный flow:

1. `POST /api/learning/start`;
2. выбор предмета/источника и просмотр вопросов;
3. `POST /api/answer` для проверки.

API:
`/api/learning/start`, `/api/answer`.

### 3.5. Quiz

Последовательность:

1. Setup получает sources и параметры;
2. `POST /api/attempts/start`;
3. ответ пользователя проверяется через `POST /api/answer`;
4. `POST /api/attempts/submit`;
5. App сохраняет result/review и переключает view на results.

Связанные файлы:
[src/pages/SetupPage.tsx](../../src/pages/SetupPage.tsx),
[src/pages/QuizPage.tsx](../../src/pages/QuizPage.tsx),
[src/pages/ResultsPage.tsx](../../src/pages/ResultsPage.tsx).

API:
`/api/attempts/start`, `/api/answer`, `/api/attempts/submit`,
`/api/attempts/abandon`, `/api/attempts/history`.

Переход с попыткой на home/logout вызывает abandon в App.

### 3.6. Редактор тестов

[src/pages/TestEditorPage.tsx](../../src/pages/TestEditorPage.tsx) предоставляет
список тестов, редактирование/черновик, дублирование, версии, публикацию,
импорт/экспорт и создание теста.

Основные flow:

- загрузка subjects и тестов;
- открытие теста/черновика/версии;
- сохранение draft;
- publish;
- history/restore;
- duplicate/archive/delete;
- import preview/apply;
- selective/full export JSON/CSV;
- переход к печатным вариантам.

API:
`/api/editor/tests`, `/api/editor/test`, `/api/editor/publish`,
`/api/editor/import`, `/api/editor/export`.

### 3.7. PDF-варианты

[src/pages/TestPrintPage.tsx](../../src/pages/TestPrintPage.tsx) получает
published catalog, выбирает предмет/темы, настройки распределения и вариантов,
затем запрашивает sources и локально создаёт PDF.

API:
`/api/editor/export?format=print-catalog`,
`/api/editor/export?format=print-source`.

PDF-код находится в [src/utils/test-pdf.ts](../../src/utils/test-pdf.ts).

### 3.8. Админка

[src/pages/AdminPage.tsx](../../src/pages/AdminPage.tsx) работает с tenants
и identities. App разрешает доступ роли admin или superadmin,
но tenant-less ветка есть и у tenant-less состояния selection.

API:
`/api/admin/tenants`, `/api/admin/identities`.

### 3.9. Help

[src/pages/HelpPage.tsx](../../src/pages/HelpPage.tsx) доступна из основных
ролей и описывает portal/editor/help flows.

## 4. Ключевые frontend/API зависимости

| Сценарий | Frontend | Основные API |
| --- | --- | --- |
| Auth | LoginPage, App | auth/session, auth/login, auth/logout |
| Tenant | TenantSelectPage, App | auth/tenant, auth/session |
| Catalog/home | HomePage, App | catalog |
| Learning | LearnPage | learning/start, answer |
| Quiz | SetupPage, QuizPage, ResultsPage | attempts/start, answer, attempts/submit/abandon |
| Editor | TestEditorPage | editor/tests, editor/test, editor/publish, editor/import, editor/export |
| PDF | TestPrintPage | editor/export print-catalog/print-source |
| Admin | AdminPage | admin/tenants, admin/identities |

Серверный роутинг находится в [api/index.ts](../../api/index.ts).
Handlers сгруппированы в [api-handlers/](../../api-handlers/).

## 5. Состояния loading/empty/error/permission denied

### Общие

- первичная auth-проверка: full-page loading `Spin`;
- catalog loading: full-page loading;
- catalog error: system message с повтором и выходом;
- logout/tenant switching имеет disabled/loading-индикаторы в отдельных экранах;
- expired session: App сбрасывает identity/view и показывает login/error.

### Permission/UI

- privileged view может остаться в общем catalog ветвлении при отсутствии UI-условия;
- явной общепортальной страницы “доступ запрещён” для несанкционированного
  internal view нет в top-level ветвлении App;
- серверные API всё равно должны быть объектом security-проверки.

### Пустые данные

- отсутствие active tenant: отдельный tenant picker;
- каталог: собственные empty-состояния страниц;
- редактор:
  empty/no subject/test и archive controls;
- PDF:
  catalog/loading/error и отсутствие опубликованных тестов;
- results:
  явное warning-состояние при отсутствии result;
- admin/editor имеют локальные loading/error/empty элементы,
  которые требуют отдельного mobile/UI baseline.

### Ошибки

- login отображает 401/429/general service message;
- catalog ошибки имеют generic mapping;
- API errors часто обрабатываются локально на странице;
- consistency сообщений и уровней Alert/Button требует отдельного UI-аудита.

## 6. Baseline viewport matrix

Предлагаемая матрица:

- 320×568 — минимальный portrait;
- 360×800 — распространённый Android;
- 390×844 — современный portrait;
- 844×390 — mobile landscape;
- 768×1024 — tablet portrait;
- 1024×768 — tablet landscape;
- 1440×900 — desktop baseline;
- 1920×1080 — wide desktop.

Проведение фактического visual baseline не входило в этот read-only проход:
нужен запуск приложения и разрешённый test environment.

Существующий Playwright/PDF tooling:

- [scripts/capture-help-screenshots.mjs](../../scripts/capture-help-screenshots.mjs):
  интерактивный Chromium screenshot script, по умолчанию 1440×900,
  требует доступного URL и headful browser;
- [scripts/check-auth-flow.mjs](../../scripts/check-auth-flow.mjs):
  интерактивный auth-flow check на локальном API;
- [scripts/check-test-tenant-scope.mjs](../../scripts/check-test-tenant-scope.mjs):
  tenant scope проверка;
- [scripts/check-editor-formats.mjs](../../scripts/check-editor-formats.mjs) и
  [scripts/check-editor-draft.mjs](../../scripts/check-editor-draft.mjs):
  editor/check tooling;
- [scripts/check-test-pdf-layout.mjs](../../scripts/check-test-pdf-layout.mjs):
  PDF layout checks.

`package.json` содержит Playwright как devDependency.
Готового общего portal audit runner или multi-viewport mobile suite нет.

## 7. Неясные вопросы

- какие browser/OS/versions являются поддерживаемыми;
- является ли мобильная поддержка определённым минимальным width или только “без horizontal scroll”;
- какие roles допустимы и должны быть доступны в каждом tenant;
- может ли один testBank быть связан с несколькими tenants;
- нужны ли URL/deep links и browser back/forward;
- сохранение quiz state при refresh/close определено ли;
- как должен выглядеть permission-denied state;
- какие retry/recovery правила приняты для network/API errors;
- какие production-like данные и accounts доступны для мобильного/UI/security baseline;
- можно ли проверять PDF на реальных принтерах и PDF-viewer приложениях;
- актуальны ли все описанные в docs архитектурные положения относительно текущего кода.

## 8. Риски и ограничения baseline

- приложение и документация могут расходиться;
- без runtime нельзя подтвердить фактические overflow/overlap/клиппинг;
- baseline UI не проверен на реальных mobile devices;
- production environment может отличаться от локального и preview;
- API-условия tenant isolation требуют runtime/security evidence;
- проверка документов не заменяет server-side authorization review;
- список flows не охватывает все ветки editor/admin;
- существующие скрипты имеют разный уровень интерактивности и требований;
- некоторые скрипты могут зависеть от `.env.local`, credentials или доступного backend;
- этот baseline не проверял и не должен проверять secrets.

## 9. Рекомендуемый план следующего security-ревью

Следующий этап следует начать с server-side authority:

1. `api/index.ts` и все handlers auth/admin/editor;
2. server auth/request identity и MongoDB filters;
3. tenant/testBank isolation;
4. role checks по active tenant и system role;
5. sessions/cookies/logout/tenant switching;
6. login/rate limiting/audit;
7. attempt start/check/submit/abandon;
8. import/export and published version access;
9. только затем сопоставление с observed UI и permission states.

Рекомендуемый артефакт:
`docs/reviews/security-review.md`, с finding/evidence/impact/recommendation/P0/P1/P2.
Security review должен быть read-only до отдельного запроса на remediation.
