# Read-only accessibility review веб-портала

Дата: 2026-12-27.  
Режим: read-only review документации, frontend/static evidence и ограниченного
локального runtime. Не выполнялись миграции, write-команды БД, изменения кода,
конфигурации, deploy, commit или push.

## 1. Scope

Проверены входные артефакты:

- `docs/reviews/portal-baseline.md`;
- `docs/reviews/mobile-review.md`;
- `docs/reviews/ui-ux-review.md`;
- `docs/reviews/gamification-concept.md`;
- frontend по ключевым flow и общим компонентам.

Flow matrix: login, tenant/home, learn/quiz/results, editor, PDF/print,
admin, Help. Проверяемые критерии: keyboard/focus, labels и имена элементов,
ARIA/state, contrast/color, touch targets, zoom/reflow, modals/drawers/
dropdowns, live regions и mobile. Доступность gamification рассмотрена как
дополнительные требования к proposed MVP.

Ограничения: production и реальные authenticated multi-role accounts не были
доступны; локальный Vite runtime не предоставил рабочий authenticated/API
baseline. Поэтому большая часть authenticated/editor/admin/PDF/Help доказана
статически и требует отдельного runtime proof. Секреты и `.env.local` не
читались/не раскрывались.

## 2. Executive summary

В доступном evidence не подтверждены P0-блокирующие дефекты login/runtime.
Не подтверждено отсутствие P0 на authenticated screens: runtime-доступа и
multi-role pass недостаточно.

P1-приоритеты:

1. Проверить и устранить недоступность keyboard управления для password reveal;
2. Провести явный pass для live regions и announcements динамических состояний;
3. Проверить фокус и keyboard behavior модалов/drawer/dropdown на всех ролях;
4. Проверить контраст и нецветовую передачу состояния в quiz/results/gamification.

P2-приоритеты — low-height reflow, targets около/ниже 44 px, маскирующий
`overflow-x:hidden`, неполный явный именовательный контекст компонентов и
недоказанный zoom/mobile pass.

## 3. Findings P0/P1/P2

### P0

Подтверждённых P0 в доступном evidence нет. Это не означает WCAG-критический
pass для authenticated screens.

### P1

#### A11Y-P1-1 — Password reveal icon не входит в keyboard route

Статус: подтверждено в runtime DOM. `Input.Password` Ant Design показывает
suffix `eye-invisible` с `tabindex="-1"`; suffix имеет `role="img"` и
`aria-hidden="true"` в inspected DOM. В keyboard tab sequence доступны только
identifier, accessKey и Войти; password reveal не является keyboard control.

Evidence:

- `src/pages/LoginPage.tsx`: стандартный `Input.Password`;
- runtime: идентичные 390×844 tab checks дали `identifier`, `accessKey`, Войти;
- inspected DOM: eye suffix `tabindex="-1"`, `aria-label="eye-invisible"`,
  `aria-hidden="true"`.

Impact: keyboard/switch-control users могут не получить эквивалент функции
показать/скрыть пароль; скрытый password icon создаёт недоступный визуальный
control.

Recommendation: использовать keyboard-operable button с понятным `aria-label`
и согласованным accessible name (“Показать пароль”/“Скрыть пароль”), проверить
toggle state и фокус. Не полагаться на декоративный icon; AntD custom suffix
должен сохранять native control semantics.

Effort: low. Risk: low-medium.
Runtime proof: keyboard Tab/Enter/Space, screen reader names/states.

#### A11Y-P1-2 — Динамические статусные изменения не имеют доказанного live-region contract

Статус: статический/недоказанный; `aria-live`/`role=status` явным образом не
найдены в reviewed source, хотя AntD `Alert` и `message` дают часть semantics.

Evidence:

- login uses `<Alert>` for error;
- `App.tsx` uses `message.error(...)`;
- статический search не подтвердил явные `aria-live`/`role="status"` на
  динамических progress/quiz/results/loading/error surfaces.

Impact: успешные действия, gamification awards, loading completion, quiz
feedback и async errors могут не озвучиваться последовательно или могут
озвучиваться слишком шумно.

Recommendation: определить announcement contract: один `role=status`/live
region для unobtrusive progress/notices и `role=alert` только для urgent errors;
не дублировать AntD notices и собственные alerts. Проверить quiz answer
feedback, submit/results, save/publish, tenant switch, drawer/modal close.
Для gamification: award level/streak/badge и достижение цели должны иметь
озвучиваемое, краткое и неповторяющееся сообщение.

Effort: medium. Risk: medium.
Runtime proof: screen reader + async state transitions.

#### A11Y-P1-3 — Focus management модалов/drawer/dropdowns не доказан

Статус: static risk, не proven.

Evidence:

- AntD `Modal`, `Drawer` используются в editor/home; AntD `Select` —
  для dropdown/cloze/role controls;
- нет review-доказательства initial focus, Escape/close return-focus,
  trap/focus restore или nested modal behavior.

Impact: keyboard users могут потерять позицию фокуса или оказаться вне
контекстного surface при открытии/закрытии.

Recommendation: проверить native AntD modal/drawer behavior в runtime,
явно задать/проверить initial focus и return-focus для кастомных close flows;
для destructive confirmations сохранить trigger; проверить nested
import/version/modals и sessions drawer.

Effort: medium. Risk: medium.
Runtime proof: keyboard open/close/Escape/Tab, focus after close, screen reader
dialog names.

#### A11Y-P1-4 — Контраст/нецветовая передача состояния не доказаны

Статус: static risk/need proof.

Evidence:

- portal heavily uses AntD and status colors/Tags/Alerts;
- no runtime automated contrast report for all themes/states;
- gamification concept proposes progress, streak, badges and score;
  source does not establish accessible non-color indicators.

Impact: low-vision users могут не различить status/progress/error/selected
states; только цветовые badge/tag/feedback могут быть недостаточны.

Recommendation: автоматизировать contrast audit focused states и проверить
keyboard/hover/disabled/selected. Не передавать состояние только цветом:
использовать текст/иконку/pattern/aria-checked. Для gamification опубликовать
числовой прогресс, labels уровня/серии/бейджей и не rely on confetti/animation
as sole feedback.

Effort: medium. Risk: medium.
Runtime proof: axe/contrast tool + manual states.

### P2

#### A11Y-P2-1 — Login low-height reflow и длинная card

Статус: confirmed runtime/static.

Evidence:

- `portal-login` uses `place-items:center`;
- runtime 320×568: document height 678 > 568;
- 844×390: document height 654 > 390;
- login button y 425/405 and card/action requires vertical scroll.

Impact: в landscape/low-height или при keyboard может требоваться прокрутка,
основное действие не видно в initial viewport.

Recommendation: при low-height top-align и compact spacing/card padding;
сохранять browser zoom/keyboard reflow. Не фиксировать высоту и не
обрезать card.

Effort: medium. Risk: low-medium.

#### A11Y-P2-2 — Некоторые targets меньше/около комфортного 44 px

Статус: confirmed login runtime/static mobile overrides.

Evidence:

- runtime login: identifier/accessKey input 24 px high (AntD large wrapper
  may be larger? measured inner input; wrapper needs separate target audit);
- login Войти 40 px;
- prior mobile/static review found 40 px overrides in home/admin/editor.

Impact: dense touch targets могут ухудшать accuracy и не достигать
platform 44 px/24 px WCAG 2.2 target size guidance.

Recommendation: measure wrapper/control hit area (not just inner input),
provide 44 px for critical actions or sufficient spacing/exceptions;
avoid treating 40 px as equivalent to 44 px.

Effort: low-medium. Risk: low.

#### A11Y-P2-3 — `overflow-x:hidden` маскирует reflow

Статус: confirmed static.

Evidence: `src/index.css` sets `body { overflow-x:hidden }`.

Impact: clipping/overflow can be hidden rather than fixed; screen magnification
and narrow viewport may expose inaccessible content.

Recommendation: identify and fix source width constraints; use
`overflow-x:hidden` only for deliberate decorative elements, not root layout.

Effort: medium. Risk: medium.

#### A11Y-P2-4 — Labels/names and programmatic context need authenticated proof

Статус: static risk.

Evidence:

- login form labels are associated (runtime has label for input id);
- icon-only actions across portal likely require per-screen audit;
- editor labels include native `<label>` and AntD controls, but accessible names
  of composite dropdown/cloze/editor controls require runtime.

Impact: unlabeled or ambiguous controls may not be understandable via
screen reader or speech input.

Recommendation: audit accessible names for all icon-only actions,
dropdown options, radio/checkbox groups, PDF settings, admin role controls
and editor modals. Group related fields and ensure errors are associated.

Effort: medium. Risk: medium.

#### A11Y-P2-5 — 200% zoom/reflow and mobile authenticated flows not proven

Статус: not proven.

Evidence: prior mobile review and this pass have login/runtime only;
authenticated screens unavailable; no real iOS/Android/Safari pass.

Impact: 320 px/zoom/keyboard can cause clipping, overlap, lost controls or
horizontal scrolling.

Recommendation: run 320×568/360×800/390×844/844×390 and browser zoom at
200/400% across all roles, plus real iOS/Android.

Effort: medium-high. Risk: medium.

## 4. Screen/flow evidence

| Area | Static/runtime evidence | Accessibility status |
| --- | --- | --- |
| Login | Runtime 320×568/844×390/1440×900; no horizontal overflow on inspected login; vertical scroll 320/844; tab sequence works for 3 fields/actions; password reveal not in tab sequence | P1-1/P1-2/P2-1/P2-2 |
| Tenant/home | Static only; tenant switch, privileged actions and long names need runtime | P1-3/P1-4/P2-4/P2-5 |
| Learn/quiz/results | Static; answer feedback, dropdown/cloze, timers and submit need runtime/live-region/focus proof | P1-2/P1-4/P2-4/P2-5 |
| Editor | Static/modals; create/import/export/version needs focus/labels/reflow proof | P1-3/P1-4/P2-4/P2-5 |
| PDF/print | Static; download/viewer/print and settings need labels/focus/zoom proof | P1-3/P1-4/P2-5 |
| Admin | Static; tenant/identity/role forms need names/errors/focus/mobile proof | P1-3/P1-4/P2-4/P2-5 |
| Help | Static; TOC/screenshots/callouts need 320/zoom and keyboard proof | P1-4/P2-5 |

## 5. Modals/drawers/dropdowns/live regions/mobile

- AntD dialogs/drawer/dropdowns should be runtime-verified for names, focus
  trap/restore, Escape and nested surfaces.
- Native AntD state is not a substitute for application-specific live-region
  and focus-contract proof.
- Login runtime at 320×568 and 844×390 had no detected horizontal overflow,
  but vertical document overflow; `body overflow-x:hidden` prevents treating
  absence of horizontal scroll as root-layout proof.
- On-screen keyboard and browser chrome were not verified.

## 6. Gamification accessibility requirements

The concept [gamification-concept.md](gamification-concept.md) should be
implemented only with the following accessible MVP constraints:

- Progress: numeric text and labels accompany bars/rings; not only color/animation.
- Daily goal: completion status has text and accessible name, not only ring fill.
- XP/level/streak/badge: award and changes are announced once, briefly and
  without interrupting core educational feedback.
- Motion/confetti: not essential for feedback; respect `prefers-reduced-motion`,
  provide static equivalent and avoid auto animations longer than user control.
- Badge names: describe action/fact, not only icons or status.
- Streak/timezone/date: clear text and server timezone policy; no ambiguous
  calendar-only state.
- Gamification blocks must not obscure core learning/quiz actions on low-height
  or mobile layouts.
- No public leaderboard or social data is included in MVP concept; preserve
  that scope for privacy and cognitive load.

## 7. Runtime proof

Available local runtime:

- Vite dev server started; local port 5174 was used because 5173 was occupied.
- Unauthenticated login opened successfully.
- `/api/*` authenticated baseline was unavailable on local Vite; no credentials
  or secrets were requested.

Measured login runtime:

| Viewport | `document.scrollWidth` | `document.scrollHeight` | Evidence |
| --- | ---: | ---: | --- |
| 320×568 | 320 | 678 | vertical overflow; button y≈425 |
| 844×390 | 844 | 654 | vertical overflow; button y≈405 |
| 1440×900 | 1440 | 900 | no vertical overflow in inspected login |

Login elements at runtime:

- identifier input inner height 24 px;
- access key input inner height 24 px;
- Войти 238×40 px at 320×568 and 378×40 px at 844×390;
- actual control wrappers are needed for definitive target-size evidence.

Keyboard/focus runtime:

- identifier → accessKey → Войти tab sequence confirmed after browser focus;
- password reveal eye suffix is not in tab sequence;
- inspected eye suffix `tabindex="-1"` and `aria-hidden="true"`.

Unauthenticated login had no detected horizontal overflow in the available
measurements, but authenticated flows and real devices remain not proven.

## 8. Recommended remediation order

P1:

1. Make password reveal keyboard-operable with correct accessible name/state.
2. Define live-region/announcement contract for async states and
   quiz/gamification feedback.
3. Runtime-test and fix focus management/return-focus for modal/drawer/dropdown.
4. Run contrast/non-color-state audit and remediate.

P2:

1. Low-height top-aligned login and keyboard-aware compact layout.
2. Touch-target wrapper audit and 44 px-equivalent critical actions.
3. Remove root masking overflow and fix offending widths.
4. Authenticated accessible names/errors audit.
5. 200/400% zoom, 320 px and real-device iOS/Android pass.

## 9. Exit/acceptance criteria

- P1 items have runtime keyboard/screen-reader evidence, not static-only claims.
- Login and core flows work at 320 px and low-height landscape with no clipped
  or inaccessible primary controls.
- Modals/drawers/dropdowns have accessible names, initial focus, trap/restore
  and Escape behavior proven.
- Dynamic errors/status/quiz/gamification feedback use intentional live regions.
- Contrast and non-color state conveyance pass key states.
- Critical targets meet agreed 44 px/exception policy.
- Authenticated multi-role runtime, 200% zoom/reflow and real-device proof
  exist for login, tenant/home, learn/quiz/results, editor, PDF, admin and Help.
