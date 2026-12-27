# Security review веб-портала

Дата подготовки: 2026-12-27.
Режим: read-only. Не запускались миграции, write-команды базы, deploy/commit/push.
Конкретные значения env-переменных, credentials и секретов не запрашивались и не документировались.

## 1. Scope и ограничения

Проверены репозиторная конфигурация и статически review-код:

- `api/index.ts`;
- auth handlers в `api-handlers/auth/*`;
- `server/auth.ts`, `server/request-identity.ts`, `server/admin.ts`, `server/mongodb.ts`;
- catalog/answer/attempts/learning handlers;
- editor/admin/import/export/publish handlers;
- audit и tenant/testBank ограничения.

Production-like runtime и реальные MongoDB данные не использовались.
Отдельные области требуют разрешённого runtime/proxy/browser/DB proof.

## 2. Модель угроз и trust boundaries

- browser/SPA → API;
- cookie-сессия → resolved identity/session;
- active tenant → tenant/testBank;
- memberships/systemRole → серверные роли;
- import/export/editor data → MongoDB;
- forwarded headers → IP/rate-limit key;
- MongoDB → operational/audit data.

Защищаемые активы: access keys, tenant/testBank границы, drafts/published data,
attempts, audit и административные операции.

## 3. Проверенные surfaces

- `/api/*` routing;
- auth login/session/tenant/logout;
- catalog, learning, answer;
- attempts start/submit/history/abandon;
- editor tests/test/publish/import/export;
- admin tenants/identities;
- audit и health.

## 4. Findings

### P1 — Legacy access-key hashes используют unsalted SHA-256

**Затронутые файлы:**

- `server/auth.ts:165-184`
- `api-handlers/auth/login.ts:110-116`

**Evidence до remediation:** 64-символьный hex hash распознавался как legacy и проверялся как
`SHA-256(accessKey)` без соли; успешный legacy login выполнял замену на scrypt.
После remediation legacy 64 hex hashes не проходят проверку и не мигрируются автоматически.

**Impact:** При read-доступе к identity data или backup offline cracking legacy keys
проще bulk/precomputed атаками и может привести к несанкционированному доступу.

**Prerequisites:** сохранён legacy hash; нет успешного входа после которого выполнена миграция;
атакующий получил read-доступ к identity data или backup; ключ достаточно слаб для offline cracking.

**Status:** Подтверждённое наличие слабой legacy-схемы в коде. Остаток legacy hashes
в production требует runtime/DB proof.

**Статус remediation:** Код исправлен: legacy 64 hex hashes больше не принимаются
`verifyAccessKey()` и при входе не выполняется онлайн-мigration legacy hash.
Legacy identities требуют reset/revoke и выдачи нового scrypt-хеша.

**Remediation:** принудительная/управляемая миграция или reset/revoke legacy identities,
использование только salted scrypt/подобной схемы для новых ключей,
проверка отсутствия legacy hashes после migration window.

### Areas requiring runtime proof

Следующие области не оформлены как подтверждённые findings:

- trusted proxy/header model и spoofability IP/rate-limit key;
- фактические cookie `Secure` и deployed `NODE_ENV`;
- CSRF/origin controls при `SameSite=Lax`;
- transaction/topology behavior;
- runtime tenant/testBank isolation matrix;
- audit completeness/retention/access/alerting;
- deployed CORS/network/platform behavior.

## 5. Положительные контрольные выводы

- явный allowlist маршрутов в `api/index.ts`;
- random session token и хранение SHA-256 hash в БД;
- `HttpOnly`, `SameSite=Lax`, `Path=/`; `Secure` при production-среде;
- logout удаляет session и clears cookie;
- новые access keys используют salted scrypt;
- resolved active tenant/testBank серверно, а handlers в основном scope MongoDB;
- attempts и learning дополнительно привязаны к identity;
- editor endpoints требуют active tenant и editor/admin/superadmin контекст;
- tenant-admin не может назначать tenant-admin/superadmin;
- tenant selection сверяется с server-derived available tenants;
- import limits и testBank/tenant constraints присутствуют;
- audit avoids access keys/passwords и DB errors redaction.

## 6. Непроверенные области и допущения

- forwarded-header trust зависит от реальной платформы/proxy;
- cookie flags и CSRF требуют browser/deployment proof;
- complete tenant/testBank isolation требует controlled accounts/data;
- MongoDB topology и transactional behavior требуют runtime;
- audit operational controls требуют production/ops evidence;
- Vercel/CDN/CORS/network behavior требует deployed configuration.

## 7. Рекомендуемый порядок remediation

1. P1: убрать legacy unsalted SHA-256 или принудительно мигрировать/revoke/reset.
2. Зафиксировать trusted proxy/header contract для rate limiting.
3. Проверить cookie flags и необходимость явных CSRF/origin controls.
4. Провести runtime tenant/testBank isolation matrix.
5. Проверить import/export, transaction failure/retry и audit operations.

## 8. Рекомендуемые тесты и критерии закрытия

- legacy migration/reset/revoke и отсутствие legacy hashes после window;
- valid/invalid/unknown login, timing/enumeration и failure threshold;
- forwarded-header spoofing в разрешённом production-like окружении;
- session expiry/logout/revoked identity;
- browser cookie flags;
- negative matrix для всех ролей и двух tenants;
- cross-user/tenant attempt access;
- published/draft/archived test visibility;
- cross-tenant import/export/publish/editor access;
- audit absence of secrets/tokens/keys;
- unknown `/api/*` routes/methods и rewrites.

Security review не подтверждает отсутствие риска там, где runtime proof отсутствует.
