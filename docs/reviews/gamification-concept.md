# Концепция MVP геймификации учебного портала

Дата подготовки: 2026-12-27.
Режим: read-only концепция. Документ не предполагает изменение кода, БД,
конфигурации, deploy, commit или push.

## 0. Исходная модель и границы

Документ основан на:

- `docs/reviews/portal-baseline.md`;
- `docs/reviews/ui-ux-review.md`;
- `docs/reviews/security-review.md`.

Портал — SPA с внутренним `view`-state и серверными API. Основные роли:
learner, editor, admin в active tenant и глобальный superadmin. Геймификация —
не замена серверной авторизации и не должна расширять права ролей.

Изученный учебный контур:

1. Learning: `/api/learning/start`, затем проверка ответов через `/api/answer`;
2. Quiz: setup → `/api/attempts/start` → live/end проверка ответов →
   `/api/attempts/submit` → results;
3. `/api/attempts/abandon` и `/api/attempts/history`;
4. переход с active quiz на home/logout вызывает abandon.

Security-контекст требует считать геймификационные награды серверно
авторитетными данными: прогресс нельзя доверять browser state или клиентским
событиям. MVP не реализован и не затрагивает известные security-находки,
включая tenant/testBank scope и runtime-проверки. Любой механизм должен пройти
набор минимум для двух tenants/testBanks до включения.

## 1. Продуктовая цель

Увеличить регулярную полезную учебную активность без подмены обучения
соревновательностью и без создания стимулов к списыванию или повторению ради
баллов.

### 1.1. Goals

- повысить долю пользователей, которые возвращаются к обучению;
- повысить долю пользователей, завершающих начатое quiz;
- дать learner понятную обратную связь о прогрессе;
- поддержать саморегуляцию через небольшие ежедневные цели;
- не ухудшить точность оценивания, качество разборов и доверие к результатам.

### 1.2. Гипотезы

| ID | Гипотеза | Проверка |
| --- | --- | --- |
| H1 | Наглядная ежедневная цель и обратный счёт серии повышают возврат при сохранении качества ответов | A/B на версию с goal/streak и control |
| H2 | Прогресс по источнику и milestone после освоения темы повышают completion | Сравнение completion learning и quiz |
| H3 | XP за валидные завершённые учебные события является более понятной обратной связью, чем raw счётчики | Проверка comprehension и просмотров прогресса |
| H4 | Небольшие badges-маркеры реальной активности поддерживают мотивацию без публичного рейтинга | Badge eligibility и opt-in статистика |
| H5 | Ограничение reward-антиабьюза не снизит заметно учебную активность или satisfaction | Сравнение корректно засчитанных сессий и жалоб |

## 2. MVP-механики

MVP ограничен одним учебным tenant-контекстом и серверным профилем learner.
Роли editor/admin/superadmin сохраняют служебные функции; для них gamification
может быть скрыт либо не начислятся до отдельного решения.

### 2.1. Ежедневная цель

- цель: несколько (начальное предложение — 10) валидных учебных действий в день;
- действие засчитывается только серверно валидным answer/check или завершённым
  quiz-событием;
- цель настраивается пользователем в пределах продуктовых минимумов и максимумов;
- прогресс не зависит от количества попыток одной и той же операции;
- в UI показываются цель дня, выполненное количество и мягкое напоминание о
  завершении; punitive penalty не предусмотрен.

Точное число может быть конфигурируемым на сервере, не hard-coded в концепции.

### 2.2. XP и уровни

- XP начисляется один раз за дедуплицированное server-side событие;
- learning: небольшой фиксированный XP за уникальное валидное учебное действие;
- quiz: XP за completed attempt пропорционально не только raw score, но и
  завершению; предложенная формула MVP должна быть простой и опубликованной:
  `base quiz XP + score component`, с дневным soft cap;
- уровни определяются кумулятивными XP-порогами; уровни не дают права доступа,
  привилегий или разблокировки контента;
- ответ пользователя не должен публично аффилиироваться с XP: клиент получает
  только своё обновление прогресса.

### 2.3. Серии

- streak — последовательные календарные дни с выполненной дневной целью;
- timezone пользователя или tenant policy фиксируется сервером;
- пропущенный день сбрасывает или замораживает streak согласно явной правилам;
  MVP лучше без покупки восстановления и сложных freeze-механик;
- streak не должен начисляться за системные или повторные события;
- UI объясняет timezone и дату расчёта.

### 2.4. Бейджи

MVP — небольшой набор достижений на основе фактов:

- первый завершённый learning session;
- первый submitted quiz;
- 3/7 последовательных дней цели;
- milestone прогресса по источнику;
- несколько уровней XP.

Награждение идемпотентно. Бейджи не нужны для разблокировки платных/учебных
функций. Названия должны описывать действие, а не соревновательный статус.

### 2.5. Прогресс и обратная связь

- в home/learn/results показывается краткий gamification summary;
- детальный профиль: XP, уровень, streak, badges, прогресс дневной цели;
- в results акцент — разбор, correctness и учебный следующий шаг; XP не заменяет
  educational result;
- при low-height/мобильном layout gamification-блоки не должны затенять
  core action; touch target и readable text сохраняются.

### 2.6. Не-MVP социальная механика

Публичных/tenant-wide leaderboards в MVP нет. Сопоставление пользователей,
consecutive rank и публичные профили могут быть только отдельным этапом после
privacy и anti-abuse review.

## 3. Исключённые идеи

- глобальный или локальный leaderboard;
- ставки XP, покупки за валюту и платные бусты;
- pay-to-progress, energy systems с искусственным ожиданием;
- push/SMS spam и агрессивные streak-потери;
- открытый профиль достижений;
- награды за время на странице или частоту кликов;
- награды за количество попыток, просмотров или простое открытие learn/quiz;
- сложные лиги, турниры и peer-компетенции;
- награды за скорость ответа в live/таймере;
- «восстановление серии» за дополнительные попытки или внешний внешний action;
- программируемые пользователем arbitrary XP и badges;
- геймификация editor/admin операций ради служебного scoring;
- графики, которые раскрывают персональные данные другим tenant/участникам.

## 4. Server-side data model (концептуально)

Ниже — логические сущности, не SQL/MongoDB schema proposal и не миграция.
Имена коллекций/полей могут быть приняты только при отдельном проектировании.

### 4.1. GamificationProfile

- identity ID;
- tenant ID;
- testBank ID;
- cumulative XP;
- level/level-derived value;
- timezone and date policy;
- daily goal;
- current streak;
- longest streak;
- last qualifying local date;
- profile status/preferences;
- created/updated timestamps.

Один профиль должен быть однозначно адресуем ключом
`(tenantId, testBankId, accessIdentityId)` либо эквивалентом. При смене
testBank или tenant не использовать XP другого контекста как единое публичное
значение без явного product decision.

### 4.2. GamificationEvent

- immutable event ID / idempotency key;
- identity, tenant и testBank;
- canonical source: learning answer или attempt submit;
- source session/attempt ID;
- event type;
- occurredAt/server receivedAt;
- XP delta;
- dedupe/status and reason;
- policy/version;
- optional sourceKey/test/subject category (минимально необходимое).

Засчитывание и запись результата XP должны быть атомарными или
идемпотентно-воспроизводимыми. Повторный submit/answer/retry не должен
добавлять награду. Событие должно ссылаться на уже серверно валидированный
learning session или attempt.

### 4.3. DailyProgress

- identity/tenant/testBank;
- local date;
- qualifying actions count;
- XP earned in the day;
- goal;
- completion status;
- UTC/server timestamps.

Soft cap по XP и лимиты учебных действий задаются policy и проверяются сервером.

### 4.4. Award

- badge/achievement code;
- identity/tenant/testBank;
- earnedAt;
- source event or threshold;
- award policy version;
- revoked/hidden status (для moderation/support).

Award выдаётся серверно и содержит audit trail.

### 4.5. PolicySnapshot

- policy version;
- XP formula and caps;
- goal limits;
- streak timezone policy;
- badge eligibility;
- effective dates;
- tenant/testBank applicability.

Изменения policy не должны незаметно переписывать исторические XP. Нужны
effective dates или снапшоты расчёта.

### 4.6. Минимальный API-контракт

Клиент может читать только разрешённый для его identity профиль. Возможные
server-side endpoints не являются реализацией и требуют отдельного дизайна:

- read own summary/progress;
- read own awards;
- update own preferences (goal/timezone policy-поддержка);
- internal/authorized completion hooks используют canonical learning/attempt
  events, а не browser-supplied XP.

Клиентские ответы не должны принимать `xpDelta`, award code или completed
status. События завершения остаются под серверным handler-контролем.

## 5. Anti-abuse

### 5.1. Источники истины

- learning reward может создаваться только после успешно связанного с identity,
  tenant/testBank learning session и валидной server review;
- quiz reward — только после валидного submitted attempt того же identity;
- XP и award не начисляются клиентским POST или на основании UI timers;
- abandoned, expired и already submitted attempt не является завершённым
  событием для награды;
- повтор проверки одного и того же canonical события дедуплицируется.

### 5.2. Ограничения

- soft cap XP по учебному day/window;
- лимит уникальных test/question events без запрета обычного повторного изучения;
- лимит частоты не должен блокировать корректное answer flow по ошибке;
- учитывать retries, network duplication и idempotency keys;
- не выдавать награды при расхождении active tenant/testBank/session/attempt;
- серверно журналировать отклонённые policy-события без избыточных персональных
  ответов;
- администратор не может вручную выдавать произвольные XP через обычный UI;
  ручная коррекция требует отдельный audit/approval context.

### 5.3. Коррекция и отказ

Нужны причины корректировки: duplicate, invalidation, policy change,
content/version change, suspected abuse, support restoration. Коррекция должна
быть reversible или audit-able, а не silent mutation. Не раскрывать клиенту
детали anti-abuse правил или внутреннюю идентификацию подозрительных accounts.

### 5.4. Известные security-зависимости

Перед MVP геймификации должны быть закрыты или явно приняты ограничения:

- runtime tenant/testBank isolation для catalog, learning, answer и attempts;
- корректная фильтрация attempt submit/history/abandon по testBank;
- session/cookie/CSRF/trusted proxy и роль-модель;
- access review для данных наград и audit;
- transaction/retry и duplicate semantics.

Геймификация не считается готовой, если эти зависимости остаются
неподтверждёнными на двух tenants/testBanks.

## 6. Приватность

- XP, streak и awards — данные личности и tenant-контекста, минимально
  необходимый набор;
- MVP не публикует прогресс другим пользователям;
- не показывать tenant-wide ranking и cross-tenant comparative metrics;
- не добавлять персональные данные в gamification events сверх необходимости;
- не отправлять source-level прогресс аналитике в raw виде без согласованной
  privacy-политики;
- отдельное согласие не требуется по умолчанию для собственной учебной
  аналитики, если это не меняет основы обработки/законодательное requirement;
- пользователь получает возможность скрыть streak/badges в собственном UI
  или удалить/анонимизировать profile согласно общему retention policy;
- support/admin данные требуют RBAC, purpose limitation, audit и ограниченного
  retention.

Рекомендуемый MVP privacy baseline:

- own-only display;
- минимальная product analytics;
- pseudonymous/aggregate tenant reporting;
- отказ от cross-tenant и third-party sharing;
- явное описание timezone/streak и собственных достижений.

## 7. Метрики и эксперименты

### 7.1. North-star и guardrails

North-star:

- доля eligible learners с полезным возвратом в учебный портал и завершенным
  учебным событием за rolling 7/28 дней.

Guardrails:

- completion/abandon quiz;
- доля invalid/duplicate/abused events;
- доля users с жалобами/отказом от streak;
- median score and score distribution;
- доля support requests из-за XP/streak;
- learning/quiz error и latency;
- tenant/testBank isolation failures.

### 7.2. Финальные метрики

- D1/D7/D28 return;
- activation: первый learning/quiz completion;
- 7-day activity and goal completion;
- quiz start→submit completion;
- learning answer→next action;
- streak retention и loss reason;
- XP comprehension survey;
- badge claim/view rate;
- opt-out/hide rate;
- cross-role and cross-device usage;
- 320/390/844×390 usability indicators.

### 7.3. Эксперименты

- Experiment G1: control vs daily goal + compact progress;
- Experiment G2: XP summary vs XP summary + level/badges;
- Experiment G3: streak text vs no-streak, с guardrails;
- Experiment G4: source progress vs general progress.

Эксперимент должен иметь:

- predefined hypothesis;
- server-side assignment;
- eligibility rules;
- minimum runtime and tenant safety;
- no cross-user comparison;
- pre-registered primary metric and guardrails;
- stop rule при isolation/security, severe UX или learning-quality degradation.

Не запускать персонализированный эксперимент на чувствительных
cross-tenant данных до runtime proof.

## 8. Риски и зависимости

| Риск/зависимость | Влияние | Митигация |
| --- | --- | --- |
| Неподтвержденная tenant/testBank isolation | утечка/неверная награда | контрольная matrix и gating rollout |
| Farming XP/duping/retry | обесценивание и злоупотребление | серверная истина, dedupe, idempotency, caps |
| Streak вызывает guilt/pressure | отток и жалобы | soft reset, opt-out, нейтральный language |
| Геймификация смещает на score вместо обучения | ухудшение качества | награды за завершение, разборы, guardrails |
| UI и current discrepancies | основная функция кажется сломанной | воспроизвести setup-start/print прежде связанного UI |
| Internal SPA views без routing | refresh/back/UX | не усложнять MVP routing без решения policy |
| Низкие touch targets/overflow | непригодность mobile | 44 px/эквивалент, 320/390/844×390 proof |
| Непрозрачная policy XP | недоверие | прозрачные правила и policy version |
| Аналитика раскрывает персональное | privacy risk | own-only, aggregate, retention, RBAC |
| Изменение формулы/статистики | спорные результаты | effective dates и snapshots |

Ключевые внешние зависимости: tenant/testBank RBAC; attempts/learning server
semantics; MongoDB transaction/dedupe capability; timezone policy; analytics
access; support workflow.

## 9. Rollout

### Этап 0. Readiness

- закрыть или принять известные security/runtime risks;
- провести tenant/testBank matrix;
- проверить setup start и print discrepancies отдельно;
- определить timezone/streak policy;
- определить data retention и privacy baseline;
- установить без изменений в production данную концепцию как входной artifact.

### Этап 1. Spec & instrumentation

Отдельный проектный этап должен спроектировать schemas/API/policy и события.
Не применять к текущему приложению в рамках данного read-only запроса.

До включения должны быть:

- server canonical event hooks;
- idempotency/dedupe;
- policy snapshot;
- audit and support correction;
- own-profile endpoint/UI;
- мобильные и accessibility acceptance tests.

### Этап 2. Internal pilot

- два внутренних tenant/testBank contexts;
- learner-only accounts;
- goal/streak/XP/badges MVP;
- без leaderboard;
- daily review isolation, duplicates, fraud, UX и learning outcomes;
- kill switch/feature disable должна быть предусмотрена на проектном уровне,
  но конкретная конфигурация не является частью концепции.

### Этап 3. Small rollout

- небольшой процент eligible learners или ограниченный tenant;
- мониторинг guardrails;
- ежедневный review первых 7–14 дней;
- rollback/disable по security or UX stop criteria.

### Этап 4. Expand

- расширение только при отсутствии tenant/testBank/security issues;
- один эксперимент за раз;
- расширять audience и длительность постепенно;
- не включать social features до отдельного privacy/abuse review.

### Этап 5. Evaluation

- оценить primary/guardrail metrics и qualitative feedback;
- принять решение: keep, iterate или stop;
- удалить неиспользуемые badges/policy или архивировать исторические данные;
- документировать формулы и effective dates.

## 10. Критерии готовности MVP

MVP считается готовым к пилоту только если:

- награды начисляются только серверно и из canonical sessions/attempts;
- повтор, retry и duplicate не создают второе начисление;
- tenant/testBank и role matrix проходят controlled runtime proof;
- own profile не раскрывает чужие identity или cross-tenant данные;
- quiz/learning flows не ухудшаются по completion/error metrics;
- 320×568, 390×844 и 844×390 core flows usable;
- XP, streak и timezone правила понятны пользователю;
- есть correction/audit/support process;
- experiment и rollback/disable plan согласованы;
- нет включения leaderboard/social mechanics.

## 11. Рекомендуемый минимальный MVP

Для первого релиза достаточно:

1. server-side daily goal;
2. XP и уровни на canonical learning/attempt events;
3. streak без сложных заморозок;
4. 3–5 бейджей;
5. own-only progress card на home/results;
6. без leaderboard и публичных профилей.

Этот набор проверяет основную мотивационную гипотезу при минимальном
поверхностном риске. Расширение должно следовать evidence, а не набору
механик ради их наличия.
