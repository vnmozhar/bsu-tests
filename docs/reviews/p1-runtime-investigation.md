# P1 runtime investigation — dev environment

Дата/время начала: 2026-12-27. Среда: локальный macOS dev-кластер приложения. Исследование read-only: код, БД, production config и миграции не менялись; deploy/write/commit/push не выполнялись. Значения cookies, keys и credentials intentionally omitted.

## Scope и ограничения

Проверены обычный headful Chromium/Playwright и локальный frontend на `http://127.0.0.1:5173` с dev-сессией роли editor. Backend Vercel dev слушает порт 3000; Vite проксирует `/api/*` на backend. Для неразрушающей проверки использовался существующий 0600 storage-state без вывода его содержимого.

Недоступно/не подтверждаемо только из browser-visible session response: внутренний testBank id не раскрывается `/api/auth/session`; точное mapping tenant→testBank может быть подтверждено только server-side identity/config (не читалось в целях минимизации доступа). Не было доступа к production; делался вывод только по dev/API behavior.

## Reproduction

1. Запущен Chromium headful через Playwright, создан контекст с существующей editor storage state (cookie `portal_session`; значение не выводилось).
2. Открыта `http://127.0.0.1:5173/`; приложение показало активную editor-сессиию `test-editor`.
3. На home нажато «Начать тест» → setup-page.
4. На setup-page нажато «Начать тест»; наблюдался `POST /api/attempts/start` и переход в quiz view.
5. Перезагрузка на home, доступен control «Редактор тестов» (role/aria name); editor открыт.
6. В editor нажато «Создать PDF варианты»; открыт print view и выполнен catalog request.

## Evidence

### Runtime/session/tenant

- `GET /api/auth/session` = 200.
- Browser-visible identity: identifier `test-editor`, `systemRole = null`, active tenant `edutests`, membership `{ tenantId: edutests, role: editor }`; tenants response содержит tenant `edutests`.
- В browser session API нет полей testBank id (`identity`/`tenants` keys не содержат его). Это не означает отсутствие testBank: catalog/print requests successfully resolved tenant-scoped data.
- Cookie in browser context: only `portal_session`, domain `127.0.0.1`, path `/`, HttpOnly, non-Secure, SameSite=Lax; value not captured.
- Local `.env.local` names: `MONGODB_URI`, `MONGODB_DB_NAME`; values redacted/not accessed for reporting.

### Test-start

- Setup route/state rendered normally: 510 questions, source “Все вопросы”, count/time/feedback controls, enabled start button.
- `POST /api/attempts/start` = 201; subsequent quiz view is populated (10 questions in reproduced default setup, navigation 1–10).
- Request was observed once; no `pageerror` and no application console error tied to attempt start.
- An AntD deprecation warning (`InputNumber addonAfter`) appeared in console and is unrelated to attempt success.

### Print catalog

- Editor initially showed 0 tests until a subject was selected; this is normal for subject-first editor UI (print path is independent).
- `GET /api/editor/export?format=print-catalog` = 200 and resolved 28 published tests.
- Print subjects observed: Аграрное право, Криминология, МЧП, Уголовный_Процесс, Уголовный_Процесс (28 tests total).
- Editor subject API returned 5 subjects; print API and catalog are tenant-scoped and populated.
- Print page rendered fully: subject/test selection, N/M/sheets, allocation, shuffle, and «Сформировать PDF» controls.
- `/api/catalog` = 200 and returned 34 sources in a separate check.

### Console/pageerror/network

- Reproductions had Vite debug messages (`[vite] connecting/connected`) and React DevTools info.
- No `pageerror` in successful runs.
- Initial run logged one generic resource 404; in a subsequent isolated print/catalog run no failed or 4xx/5xx resources were observed. The 404 URL was not captured/reproduced, so source and impact remain unconfirmed (likely asset/browser tooling, not established).
- AntD warnings: `InputNumber addonAfter` deprecated and `Spin tip` only nested/fullscreen (console-only; not reproduction blockers).
- Network showed React/Vite StrictMode/dev-style duplicate auth/editor/catalog requests (for example `/api/auth/session`, `/api/editor/tests?subjects=1`, print catalog). Duplicates were requests at dev runtime level, not necessarily application/API failures; responses were 200.

### React handlers/local state

Source and runtime behavior consistent:

- `App.handleStart(count, mode, seconds, sourceKey)` guards `startingTest`, POSTs `/api/attempts/start` with source/count/feedback/time, then sets `questions`, `attemptId`, `feedbackMode`, `secondsPerQuestion`, and view=`quiz`; finally resets `startingTest`. Start success was 201 and transition occurred.
- `App` has separate state for `view`, `identity`, `sources`, catalog loading/error, questions, feedback/time, attemptId, tenant switching, starting/abandoning, and quiz results.
- Session bootstrap runs `/api/auth/session`; on 401/unexpected errors it updates auth state/session-expired behavior.
- Print page local state includes catalog, loading/generating, subject, selected test ids, questionCount, sheetCount, variantCount, allocation mode/manual percentages, selection/order state and generated PDF files. `useEffect(loadCatalog)` fetches `/api/editor/export?format=print-catalog`.
- Editor «Создать PDF варианты» calls `onOpenPrint` → App sets view=`print`; print page back handler returns to editor.

### HMR/bundle актуальность

- Vite dev server on 5173 responds 200 for `/@vite/client`, `/@react-refresh`, source modules and `src/App.tsx`.
- App.tsx dev response 200, `Cache-Control: no-cache`, ETag and Last-Modified present; response contains React refresh markers and `/api/attempts/start`/`handleStart` code markers.
- Vite dependencies include React 18 dev/pre-bundled chunks and AntD chunks.
- Browser console confirmed `[vite] connected`; React refresh/HMR client loaded.
- This evidence confirms that the reproduced browser is using the Vite dev transform for the tested run, not a stale static `dist` build; it does not prove that every prior/hypothetical P1 run had the same bundle.

## Root cause hypothesis

No reproducible P1 runtime root cause was found in the requested happy path. Likely hypotheses for a previously reported P1, ranked:

1. **Session/storage-state or role/tenant mismatch in dev automation** — most plausible if automation used stale/other-role storage or a tenant without active testBank, but not supported by this run (editor session was valid and tenant-scoped APIs returned data).
2. **Stale/non-HMR-matching automation bundle/session** — plausible for inconsistent UI/API behavior, but contradicted for this reproduction because Vite HMR client, refresh preamble and current source endpoints were observed.
3. **Environment/proxy split (5173 frontend vs 3000 Vercel dev/API)** — possible if automation targets the wrong origin or 3000/5173 processes are mismatched; in reproduced flow APIs succeeded via 5173 proxy and responses were 200/201.
4. **Application bug in a specific untested branch/print generation/subject selection** — unconfirmed. Print catalog and start worked; PDF generation itself was not requested/completed in reproduction because no tests were selected and no generation-write action was needed for read-only investigation.

## Confirmed vs unconfirmed

### Confirmed

- Editor session, tenant and role resolve successfully.
- Setup → `/api/attempts/start` works and transitions to quiz (201).
- Editor → print catalog works; print catalog is populated (28 tests) and print page renders.
- `/api/catalog` is populated (34 sources).
- Vite 5173 HMR/bundle is active and source is served no-cache.
- No reproducible pageerror or P1-blocking console/network failure.
- Duplicated dev requests and AntD warnings exist but did not block flows.

### Unconfirmed

- Exact prior failure symptom and reproduction trigger (no incident details or failing automation trace supplied).
- TestBank id mapping for editor tenant (not exposed in browser session payload).
- PDF generation endpoint/output (would require generation action/download and potentially PDF artifacts; generation was not executed for read-only scope).
- Initial generic 404 source/impact (not reproduced and URL unavailable), though likely unrelated or asset/browser tooling.
- Whether a stale bundle is the cause of an earlier run (current run is current enough to load Vite source, but prior run not verified).

## Recommended fix

No code fix is justified by reproduced evidence. Recommended follow-up, no code/config change unless independently approved:

1. If P1 recurred in automation, capture automation-specific origin, browser storage-state age/hash, role, active tenant, request/response status and body error codes (redacted), and console/pageerror with exact URL for 404.
2. Add/verify automation preflight: expect dev 5173, wait for `/api/auth/session` 200, assert role/tenant and print-catalog non-empty if test scenario requires data, and fail with sanitized diagnostics instead of generic P1.
3. Pin automation to one dev process/origin and validate Vite 5173 and Vercel 3000 are both healthy/current before launch. If issue is stale HMR/bundle, use `Cache-Control: no-cache`/hard reload or restart dev process after diagnosis; do not guess production config.
4. Investigate PDF generation separately with a controlled subject/test selection and only after read-only reproduction is complete; capture server error code, not PDF/question payloads.
5. Clean/deprioritize AntD console warnings separately; they are not evidence for this P1. Resolve the single transient 404 only after URL/source is captured.

## Classification

**No confirmed app bug reproduced.** The requested normal flows work in the tested dev runtime. Primary classification is **not established / requires automation or prior incident evidence**:

- **Dev automation:** potentially responsible if stale storage-state, wrong role/tenant, wrong origin/process, or a stale automation bundle caused prior P1. This is the leading hypothesis for a reported-but-not-reproduced P1.
- **Dev runtime:** not confirmed as failing; Vite HMR/bundle and Vercel API proxy behavior looked healthy. It could become runtime-classified if exact 5173/3000 mismatch or process restart evidence is supplied.
- **App bug:** unconfirmed for start/catalog happy paths; not ruled out for PDF generation or the exact prior failing branch, which could not be reproduced from the available incident context.

Overall P1 disposition: **open but not reproducible / needs incident-specific evidence**. No changes applied.

## Fresh independent preflight (2026-12-27)

Read-only Playwright preflight was run with isolated clean contexts for
`learner`, `editor`, `admin`, and `superadmin`, using the external 0600
test-key file. No keys/cookies or their values were captured in the report.

| Role | Session | Catalog | Attempt start | Print catalog |
| --- | --- | --- | --- | --- |
| learner | 200 | 200, 34 sources | 201, attemptId present | N/A |
| editor | 200 | 200, 34 sources | 201, attemptId present | 200, 28 tests |
| admin | 200 | 200, 34 sources | 201, attemptId present | 200, 28 tests |
| superadmin | 200 | 200, 34 sources | 201, attemptId present | 200, 28 tests |

Initial unauthenticated `/api/auth/session` 401 responses are expected on
clean-context bootstrap. Login and subsequent session/catalog checks returned
200. The attached shared Browser Page remained on the login screen and is
therefore not evidence of the independent preflight contexts.

This fresh evidence further strengthens the conclusion that the requested
happy paths work in the current dev runtime. Any prior P1 recurrence is most
likely tied to automation state/origin/process-specific conditions or an
incident not captured in the available trace.
