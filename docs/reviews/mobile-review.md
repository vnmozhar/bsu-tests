# Mobile review веб-портала

Дата подготовки: 2026-12-27.
Режим: read-only mobile/static/runtime review без изменений кода, миграций,
write-команд базы, deploy, commit или push.

## 1. Scope и ограничения

Проверены:

- дорожная карта и baseline;
- security review;
- responsive/CSS в [src/index.css](../../src/index.css);
- ключевые страницы login/home/editor/print/help;
- ограниченный локальный unauthenticated Chromium runtime;
- Playwright Chromium viewport emulation.

Не проверены production-like authenticated flows, реальные mobile devices,
backend/API поведение и все authenticated screens.

Локальный Vite runtime не предоставил рабочий API: некоторые `/api/*` запросы
не были доступны для authenticated baseline. Поэтому доступна ограниченная
runtime-проверка unauthenticated login UI. Конкретные env-значения,
credentials и секреты не запрашивались и не выводились.

## 2. Tested viewports и устройства

### Chromium emulation, unauthenticated login

- 320×568;
- 360×800;
- 390×844;
- 844×390;
- 768×1024;
- 1024×768;
- 1440×900.

На доступном login runtime для проверенных viewport не обнаружен
горизонтальный скролл: `documentElement.scrollWidth` совпадал с viewport,
видимые элементы не выходили за границы окна по доступным measurements.
Это не заменяет проверку authenticated screens.

Подтверждено измерением Chromium:

- 320×568: login card требует вертикальной прокрутки и основное действие не
  полностью видно в initial viewport;
- 844×390: card выше viewport и требует вертикальной прокрутки;
- login не демонстрировал горизонтальный overflow в доступных измерениях.

Неотработано:

- реальные iOS/Android devices;
- Safari/WebKit;
- zoom 200%;
- on-screen keyboard;
- authenticated screens и роли;
- PDF/печать;
- landscape app flows с реальным browser chrome.

## 3. Findings P0/P1/P2

### P0

Подтверждённых P0 в доступном evidence нет.
Отсутствие P0 не означает отсутствие критичных проблем на authenticated screens
или реальных устройствах.

### P1

Подтверждённых P1 нет в доступном unauthenticated/static evidence.

Следующие пункты требуют дополнительного runtime proof:

- корректность editor/admin flows на минимальной ширине;
- PDF/печать в landscape;
- доступность и overlap sticky/control areas;
- zoom 200% и on-screen keyboard;
- authenticated top navigation и tenant controls.

### P2

#### M-P2-1 — Login требует вертикальной прокрутки на low-height screens

Статус: подтверждено в доступном Chromium runtime.

На 320×568 card не помещается целиком в viewport, основное действие требует
прокрутки; на 844×390 наблюдается аналогичная низкая высота usable area.

Evidence:

- [src/index.css](../../src/index.css): `.portal-login` uses
  `place-items: center`, card и отступы не адаптируются под low-height;
- фактические measurements Chromium для 320×568 и 844×390.

Impact: дополнительная прокрутка для входа, особенно в landscape и при
виртуальной клавиатуре.

Рекомендация:

- top-align login layout при недостаточной высоте viewport;
- компактные отступы в low-height/keyboard-open scenario;
- проверить keyboard-aware behavior.

Effort: средний. Risk: низкий/средний.
Real-device proof: нужен для Safari/iOS keyboard и browser chrome.

#### M-P2-2 — Некоторые touch targets около 40 px

Статус: подтверждено статически; реальное устройство/browser proof нужен.

Mobile overrides для отдельных `.ant-btn` и actions используют 40 px.
Это может быть меньше удобной hit area 44 px или большего.

Evidence:

- [src/index.css](../../src/index.css): mobile home/admin/editor overrides
  используют `40px`/`40px` action targets.

Impact: плотные или соседние targets могут ухудшать точность touch.

Рекомендация:

- провести target audit ключевых действий;
- привести критичные actions к 44 px или обеспечить достаточную hit area/spacing.

Effort: низкий/средний. Risk: низкий.
Real-device proof: нужен для touch accuracy и OS-specific browser behavior.

## 4. Positive controls

- На доступных login viewport не обнаружен горизонтальный overflow;
- mobile media query ≤575 px переводит editor и print key layouts в narrow columns;
- editor columns имеют `min-width:0`;
- [src/index.css](../../src/index.css) содержит narrow help/editor/print/admin rules;
- help layout перестраивается в один столбец ≤768 px;
- sessions drawer использует full narrow width;
- ряд текстовых элементов использует `overflow-wrap:anywhere`.

`body { overflow-x: hidden }` маскирует overflow и не является доказательством,
что элемент не выходит за viewport. Источник ширины нужно исправлять,
а не только скрывать.

## 5. Экран за экраном

### Login

Подтверждено: low-height vertical scroll и неполное initial viewport для
320×568/844×390; horizontal overflow не обнаружен.

Не proven: authenticated redirect, errors, password manager/autofill,
virtual keyboard и Safari behavior.

### Tenant selection

Static: вероятно повторяет card patterns.
Runtime не доступен.

Proof needed:

- несколько tenants;
- длинные names;
- keyboard/scroll;
- switch/selection states.

### Home

Static: mobile top actions absolute/flex, identity ограничен viewport-фракцией,
tenant select и action icons могут быть плотными.

Proof needed:

- authenticated 320 px state;
- много privileged actions;
- длинный identity/tenant name;
- wrapping.

### Learn / setup / quiz / results

Static: основные containers используют narrow/mobile rules.

Proof needed:

- long questions/options;
- cloze/dropdown;
- live/end feedback;
- submit/results/history;
- 320 px and keyboard.

### Editor

Static:

- ≤575 px editor columns/metadata are one-column;
- header/actions adapt;
- mobile modals and editor controls require runtime proof.

Proof needed:

- import preview;
- version history;
- dropdown/select;
- save/publish/confirm;
- 320 px and keyboard.

### Print/PDF

Static:

- print number fields become one-column на ≤575 px;
- weight row сохраняет 118 px input column.

Proof needed:

- PDF preview/export;
- 844×390 landscape;
- print/PDF viewer;
- long subjects/tests;
- manual weights.

### Admin

Static:

- membership row becomes one-column ≤575 px.

Proof needed:

- tenant/identity lists;
- long names;
- role tags;
- create/edit controls;
- keyboard.

### Help

Static:

- ≤768 px help layout becomes one column.

Proof needed:

- screenshot scaling;
- callouts;
- long sections;
- narrow scrolling.

## 6. Cross-device / landscape findings

Подтверждено Chromium emulation:

- 844×390 login требует vertical scroll;
- 320×568 login не помещается целиком;
- horizontal overflow не обнаружен.

Не подтверждено:

- iOS/Android safe areas/notches;
- dynamic browser chrome;
- virtual keyboard landscape;
- sticky/fixed behavior;
- PDF/print in real viewers.

## 7. Неясные допущения

- roadmap matrix является целевой минимальной поддержкой;
- 320 px считается минимальной шириной;
- mobile support включает real iOS/Android pass;
- authenticated flows требуют isolated test accounts и доступного API;
- отсутствие overflow на login не гарантирует отсутствие на authenticated pages;
- PDF/print является обязательной частью mobile matrix.

## 8. Рекомендуемый MVP набора исправлений

1. Adapt low-height login: top-aligned/compact layout for 568 px и ниже.
2. Провести touch-target audit и привести critical actions к >=44 px или
   equivalent hit area.
3. Добавить authenticated multi-viewport smoke run.
4. Проверить home top actions и print weight rows на 320 px.
5. Проверить editor/admin modals, import/version/PDF flows in portrait/landscape.
6. Исправлять источник overflow вместо скрытия им `overflow-x:hidden`,
   если real offender найден.

## 9. Критерии завершения mobile review

- основные flows проходят на 320×568 и 360×800 без недоступных controls/
  скрытого horizontal overflow;
- login usable на 844×390 и с on-screen keyboard;
- editor/admin/print no overlap/clipping/inaccessible sticky controls;
- key touch targets have 44 px or equivalent accessible hit area;
- editor/import/version modals usable narrow portrait;
- PDF/print checked tablet/phone landscape;
- real iOS/Android Safari/Chrome proof added;
- findings closed with evidence and regression screenshots.

## 10. План следующего UI/UX review

1. Восстановить разрешённый runtime/test accounts.
2. Снять authenticated baseline на 320×568, 390×844 и 844×390.
3. Отдельно проверить editor/import/modals/admin.
4. Проверить quiz/results/PDF.
5. Выполнить keyboard/zoom/focus pass.
6. Добавить real-device iOS/Android pass.
7. Объединить mobile findings с UI/UX/security priorities.
8. Не запускать migrations/write/deploy/commit/push в review pass.
