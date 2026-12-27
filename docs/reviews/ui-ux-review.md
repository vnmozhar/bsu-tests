# UI/UX-аудит веб-портала

Дата: 2026-12-27.
Режим: read-only; runtime и automated evidence из предыдущих проходов,
production и прикладной код не изменялись.

## 1. Scope

Аудит выполнен по baseline, mobile review, functional findings и frontend:

- login;
- tenant/home;
- learn/setup/quiz/results;
- editor/import/export/create-test;
- print/PDF;
- admin;
- Help.

## 2. Ограничения

- Не проверены production-like authenticated flows во всех ролях в одном проходе.
- Не проверены реальные iOS/Android, Safari/WebKit, 200% zoom и виртуальная клавиатура.
- Automated absence of request не всегда является доказательством application bug:
  automation/browser/HMR/runtime могут отличаться.
- Не проверены реальная печать/PDF viewer и завершённый submit/results.

## 3. Executive summary

Подтверждённых P0 в имеющихся evidence нет.

Основные приоритеты:

1. Разобрать start-test discrepancy: automated UI click не наблюдал
   `/api/attempts/start`, хотя direct browser-context API call получил 201.
2. Разобрать print catalog discrepancy: print UI открывается, direct
   print-catalog API получил 200, но controls не появлялись в inspected DOM.
3. Определить browser history/routing/refresh policy для внутренних `view` states.
4. Добавить явное подтверждение выхода из active quiz.
5. Проверить low-height login/setup, touch targets и authenticated modals.

## 4. Findings

| ID | Priority | Status | Flow | Impact |
| --- | --- | --- | --- | --- |
| UI-01 | P1 | Automated discrepancy | Setup → quiz | Основная функция может казаться запущенной или не запускаться |
| UI-02 | P1 | Automated discrepancy | Print/PDF | Основной print flow может не загружаться |
| UI-03 | P1/P2 | Confirmed static | Internal SPA views | Нет URL/deep-link/back/forward semantics |
| UI-04 | P1/P2 | Confirmed static | Quiz → home/logout | Active attempt может быть abandoned незаметно |
| UI-05 | P2 | Confirmed runtime/static | Login | Low-height/landscape vertical scroll |
| UI-06 | P2 | Confirmed static | Home/admin/editor/print | 40 px targets требуют touch audit |
| UI-07 | P2 | Confirmed static | Cross-portal | `overflow-x:hidden` маскирует overflow |
| UI-08 | P2/P1 | Confirmed static risk | Privileged views | Dedicated permission-denied state не подтвержден |
| UI-09 | P2 | Confirmed static/limited runtime | Cross-flow | Loading/error/retry states различаются |
| UI-10 | P2 | Static/assumption | Names/tags/layout | Длинные names могут давить layout |
| UI-11 | P2 | Static/assumption | Editor modals | Narrow-width/keyboard proof нужен |
| UI-12 | P2 | Static/assumption | Help | Screenshots/callouts need narrow proof |
| UI-13 | P2 | Static/assumption | Print/PDF | Real viewer/printer proof нужен |

### UI-01 — «Начать тест» не инициирует request в automated UI pass

Status: confirmed automated/UI discrepancy, не доказано окончательно application bug.

Evidence:

- Setup button is enabled and calls `onStart(...)` в [SetupPage.tsx](../../src/pages/SetupPage.tsx);
- automated pass не наблюдал `/api/attempts/start`;
- direct browser-context POST `/api/attempts/start` получил HTTP 201.

Impact: основной flow может казаться недоступным или неработающим.

Recommendation: воспроизвести обычный dev browser с console/pageerror/network;
проверить React handler, `starting`, `sourceKey`, guards, актуальный HMR/bundle и cache.

Priority: P1. Effort/risk: Medium/Medium. Runtime proof required.

### UI-02 — Print catalog не загружается в automated PDF pass

Status: confirmed automated/UI discrepancy.

Evidence:

- print page opened in automated pass;
- direct authenticated print-catalog API получил HTTP 200;
- subject controls/catalog не появлялись в inspected DOM.

Recommendation: проверить effect/network rerender, active tenant/testBank,
stale bundle и pageerror; добавить retry/empty/error state.

Priority: P1. Effort/risk: Medium/Medium. Runtime proof required.

### UI-03 — Internal SPA views не имеют URL/deep-link semantics

Status: confirmed static.

Evidence: [App.tsx](../../src/App.tsx) uses `view` state and `setView(...)`,
URL не меняется.

Recommendation: решить, нужны ли routing/deep links/back/forward/refresh;
если нужны — добавить URL mapping и protected-route states.

Priority: P1/P2. Effort/risk: Medium-high/Medium.

### UI-04 — Exit abandons active quiz без очевидного confirmation

Status: confirmed static.

Evidence: [App.tsx](../../src/App.tsx) вызывает `/api/attempts/abandon`
при home/logout с active attempt.

Recommendation: explicit confirmation и explanation of abandon/save policy.

Priority: P1/P2. Effort/risk: Low-medium/Medium.

### UI-05 — Login low-height

Status: confirmed runtime/static.

Evidence: 320×568 and 844×390 require vertical scroll;
[index.css](../../src/index.css) centres login via `place-items:center`.

Recommendation: top-aligned/compact low-height layout and keyboard-aware behavior.

Priority: P2. Effort/risk: Medium/Low-medium.

### UI-06 — Touch targets около 40 px

Status: confirmed static; real-device proof needed.

Recommendation: 44 px or equivalent accessible hit area/spacing.

Priority: P2. Effort/risk: Low-medium/Low.

### UI-07 — `overflow-x:hidden`

Status: confirmed static; runtime proof needed.

Evidence: [index.css](../../src/index.css) sets `body { overflow-x:hidden }`.

Recommendation: fix source widths; hidden overflow should not be primary proof.

Priority: P2. Effort/risk: Medium/Medium.

### UI-08 — Permission-denied state

Status: static risk.

Recommendation: explicit unavailable/permission-denied state for privileged
internal navigation, while server authorization remains authoritative.

Priority: P2/P1 for security expectation.

### UI-09 — Loading/error/retry consistency

Status: confirmed static/limited runtime.

Recommendation: standardize global/inline loading and error recovery across
login/catalog/quiz/editor/admin/PDF.

Priority: P2. Effort/risk: Medium/Low-medium.

### UI-10 — Длинные names/layout

Status: assumption/static risk.

Recommendation: test long tenant/identity/test names; use safe wrapping,
two-line layout or tooltip/full-name.

Priority: P2.

### UI-11 — Editor modals

Status: assumption/static.

Recommendation: test create/import/export/version-history modals at 320 px,
390 px and 844×390, with keyboard and scroll.

Priority: P2.

### UI-12 — Help screenshots/callouts

Status: assumption/static.

Recommendation: narrow-width, zoom and TOC/callout review.

Priority: P2.

### UI-13 — Print/PDF real device behavior

Status: assumption/static.

Recommendation: PDF download, viewer, print and pagination proof on
tablet/phone landscape and real printer/PDF viewer.

Priority: P2.

## 5. Screen/flow summary

- Login: low-height issue; authenticated errors and keyboard need proof.
- Tenant/home: multiple tenants, long names and dense actions need proof.
- Learn/setup/quiz/results: start discrepancy; timers/dropdowns/cloze/results need proof.
- Editor: create/import/export/version/modals need narrow runtime pass.
- PDF: catalog discrepancy; real download/viewer/print need proof.
- Admin: tenant/identity/role forms need narrow runtime pass.
- Help: narrow screenshots/callouts need proof.

## 6. Positive controls

- Available login runtime had no detected horizontal overflow.
- Mobile rules cover editor, print, admin and Help.
- Editor/print columns use `min-width:0`.
- Direct attempt-start and print-catalog API calls succeeded.
- Login maps 401/429/general service outcomes.

## 7. Remediation order

P1:

1. Reproduce setup start discrepancy.
2. Reproduce print catalog discrepancy.
3. Define SPA routing/history/refresh policy.
4. Add active-attempt leave confirmation.
5. Add authenticated multi-role runtime pass.

P2:

1. Low-height login/setup.
2. Touch-target audit.
3. Remove masking overflow where offender exists.
4. Permission-denied state.
5. Standardize loading/error/retry.
6. Editor/admin/PDF/Help proof.

## 8. Completion criteria

- Core flows work on 320 px and 390 px portrait without inaccessible controls.
- Login/setup usable at 844×390 and with keyboard.
- Setup start and print catalog discrepancies resolved or conclusively classified.
- Editor/admin/PDF modals usable without clipping.
- Critical touch targets have 44 px or equivalent hit area.
- Browser history/routing policy is documented.
- Real iOS/Android pass and PDF/print proof added.

## 9. Limitations

This review combines static/source evidence and previous automated/runtime evidence.
It does not replace authenticated multi-role real-device review, accessibility audit,
production validation or real PDF/print verification.
