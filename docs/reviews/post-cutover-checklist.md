# Production auth cutover — smoke test и rollback plan

Дата подготовки: 2026-12-27.
Режим: read-only. Этот документ не является разрешением на деплой или откат;
любая write-операция в Git, Vercel или базе требует отдельной явной команды.

## 1. Условие для smoke-test

Для проверки нужен разрешённый test-account с scrypt-хешем в production.
Не передавайте и не документируйте access key, session token или production URI.

При smoke-test используйте отдельную учетную запись и не производственные данные.

## 2. Production smoke-test

Выполнить вручную на `https://bsu-tests.vercel.app`:

### A. Auth

- [ ] Открыть страницу входа.
- [ ] Войти реальным разрешённым test-account.
- [ ] Убедиться, что identity и tenant отображаются корректно.
- [ ] При нескольких tenants проверить смену tenant.
- [ ] При одном tenant убедиться, что active tenant установлен автоматически.
- [ ] Обновить страницу и проверить сохранение session.
- [ ] Выполнить logout.
- [ ] После logout подтвердить, что защищённые данные недоступны.

Ожидаемый baseline:

- health: HTTP 200;
- неверный key: HTTP 401 и ожидаемое UI-состояние;
- реальный scrypt account: успешный вход.

### B. Learner

- [ ] Открыть catalog.
- [ ] Выбрать разрешённый subject/test.
- [ ] Запустить test.
- [ ] Проверить live/end feedback.
- [ ] Отправить attempt.
- [ ] Открыть results/history в допустимой модели.
- [ ] Перейти home и повторно открыть catalog.

### C. Editor/admin

- [ ] Войти account с editor/admin role в разрешённом tenant.
- [ ] Открыть editor/admin согласно роли.
- [ ] Выполнить read-only просмотр.
- [ ] Не выполнять destructive или write-действия на production до отдельной проверки.
- [ ] Для разрешённого test tenant проверить хотя бы один безопасный write flow,
  если владелец явно разрешил.

### D. Наблюдаемое отклонение

Записывать только:

- endpoint/page;
- HTTP status/UI outcome;
- время UTC;
- browser/viewport;
- reproduction steps;
- не включать key, cookie, identity, URI или secret.

## 3. Решение по legacy cutover

Read-only inventory сообщил:

- legacy 64-hex `accessKeyHash` в production = 0.

Это снижает риск существующих legacy accounts, но не заменяет smoke-test
scrypt accounts. Если smoke-test обнаружит только конкретную проблему deploy,
сначала проверить source commit deployment в Vercel Dashboard.

## 4. Rollback-план

Не выполнять автоматически.

Триггеры для rollback:

- реальный scrypt account не входит;
- session/logout/tenant switching ломается;
- learner/editor/admin основные flow недоступны;
- повышенное количество 401/503 или production health деградирует;
- обнаружено раскрытие данных или неправильный tenant scope.

План:

1. Зафиксировать timestamp, deployment ID/URL и симптом без секретов.
2. В Vercel Dashboard выбрать предыдущий known-good production deployment
   и выполнить его rollback/re-promotion по отдельному явному решению владельца.
3. Не откатывать MongoDB без отдельного анализа:
   auth fix не выполнял DB writes.
4. После rollback проверить health, login и session.
5. Не удалять legacy identities/keys до анализа.
6. Когда причина устранена, создать новый deployment и повторить smoke-test.

Rollback не должен восстанавливать legacy access-key fallback:
предыдущий безопасный commit или новая исправленная реализация должна
использовать только проверяемую схему hash.

## 5. Критерии продолжения

Можно продолжать к следующему review или changes только если:

- health ок;
- scrypt login/session/logout работают;
- tenant switch не меняет доступ к чужому tenant;
- learner/editor/admin разрешённые flow работают;
- нет повторяющейся production ошибки;
- владелец подтвердил smoke-test.
