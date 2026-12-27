# Functional/UI automated findings

Дата подготовки: 2026-12-27.
Режим: локальный dev automated review. Production и прикладной код не изменялись;
ключи и cookies в документ не включены.

## Подтверждённые результаты

- Clean login для test learner/editor проходит в headless Chromium.
- После login learner видит home и catalog (510 вопросов).
- После login editor видит home/editor control.
- Direct authenticated API calls в browser context:
  - `POST /api/attempts/start` → HTTP 201, response `status: ok`;
  - `GET /api/editor/export?format=print-catalog` → HTTP 200.
- Набор automated role/viewport pass не выявил основных horizontal overflow,
  login fallback и API >=400 для доступных home/help/learn/setup/editor/admin/PDF surfaces.

## Найденные automation/runtime blockers

### FUI-1 — Кнопка «Начать тест» не инициирует ожидаемый network request в automated UI pass

Проверка:

- UI находится в setup screen;
- кнопка видима и enabled;
- после Playwright click automated pass не наблюдал `/api/attempts/start`;
- direct browser-context `fetch('/api/attempts/start', ...)` возвращает 201.

Статус: `confirmed automation/UI discrepancy`; требуется runtime/UI reproduction
в dev browser для определения, является ли это проблемой Playwright automation,
React handler, sourceKey state или локального bundle.

Вероятные проверки:

- console/pageerror в момент click;
- attached React handler и `starting` state;
- `sourceKey`/disabled/guard conditions;
- network request immediately after click;
- актуальная HMR/bundle и browser cache.

### FUI-2 — Print catalog не загружается в PDF screen в automated pass

Проверка:

- PDF page UI открывается;
- direct authenticated `GET /api/editor/export?format=print-catalog` → 200;
- print page automated pass не наблюдал ожидаемую загрузку subject controls/catalog;
- accessible combobox для предмета отсутствовал в inspected DOM.

Статус: `confirmed automation/UI discrepancy`; требуется runtime reproduction
для разделения пустой dev catalog, не смонтированного effect, stale bundle или
роли/tenant/testBank mismatch.

Вероятные проверки:

- network request/response in PDF page;
- `useEffect` execution и rerender;
- catalog length/subjects state;
- active tenant/testBank mapping;
- консоль/pageerror.

## Ограничения

- Не выполнен полный submit/results в automated pass.
- Не выполнена реальная генерация и download PDF в automated pass.
- Не доказано отсутствие application bug только на основании отсутствия
  Playwright network request: automation/browser/HMR/runtime могут отличаться.
- Эти findings относятся к dev/automated environment и не являются
  доказательством production-поведения.

## Следующий этап

UI/UX-аудит по существующему baseline/mobile/functional evidence,
без изменений прикладного кода. Поиск должен отделить:

- подтверждённые responsive/UI issues;
- dev/runtime blockers;
- product/UX improvements;
- items, требующие real browser interaction.
