# SaaS portal architecture notes

Status: auth, tenant access management, protected content APIs, the first test editor, and the legacy import are implemented; Production connectivity remains pending.

## Decisions so far

- The portal is intended to become a standalone SaaS project based on the current quiz app and deployed on Vercel.
- MongoDB Atlas is the selected database direction. It can be connected to the Vercel project through the Vercel Marketplace.
- Test content can have different structures. Store versioned test definitions as MongoDB documents rather than requiring every question type to share one rigid shape.
- Persist test attempts and audit events in the database. Keep attempts and audit events separate from test definitions.
- The portal login uses an access identifier and its personal access key, rather than username and password.
- Store only a secure verifier/hash for each access key, never the plaintext key. Database credentials and other secrets belong in server-side Vercel environment configuration, not source code or the browser bundle.
- The server must authorize access and score answers. Correct answers and scoring weights are excluded from the static client bundle and ordinary question/catalog responses. A single answer may be returned for an explicit learning reveal or a live-feedback check; full review is returned after attempt submission.
- The unauthenticated home page should tell visitors who lack an access identifier and key to contact the portal creator.
- Server sessions have a 12-hour absolute lifetime for the initial release.
- Limit failed login attempts to 10 per client IP per 15 minutes. Store sessions, rate limits, and audit events in MongoDB with TTL indexes.

## Tenant and access terminology

- A **tenant** is the logical customer/workspace and the security-isolation boundary.
- An **access identity** is a credential that authenticates with its own identifier and personal access key, and may have memberships in multiple tenants.
- Each tenant is linked to a test bank. Several tenants may share a bank, and several access identities may have access to one tenant.
- Tenant roles are `learner`, `editor`, and `admin`; `superadmin` is a global system role.
- A **test bank** is a collection of tests. It is a content concept and is not identical to a tenant; the same bank may be linked to multiple tenants.

Every test has a tenant owner and author. Sharing a test bank does not make its tests visible across tenants; catalog, editor, and question lookups must filter by both bank and active tenant. Attempts and audit records remain scoped to the tenant and access identity that created them unless cross-tenant reporting is explicitly required.

## Loading test content

- After authentication, load only the authorized catalog metadata needed to show available subjects and tests.
- Load a test's questions only after the user selects that test; do not download the full question bank on the home page or login.
- Every catalog and question request must be authorized and scoped to the access identity's active tenant and test bank.
- Return only question content needed by the client. Correct answers and scoring weights remain server-side and are used by the scoring API.

## Scoring

- Add the configured weights of the options selected for a question. A selected negative-weight option subtracts points within that question.
- Clamp each question's score to a minimum of zero; a penalty from one question must not reduce points earned on another question.
- For a single-select part, its maximum is the highest available option weight. For a multi-select part, its maximum is the sum of its positive option weights. Composite-question maximums are the sum of their parts' maximums.
- Store the scoring definition with the immutable test version and calculate scores on the server.

## Audit and access-key administration

- Include the client IP address in audit events and retain audit events for 90 days.
- Never include plaintext access keys in audit events.
- Record event type, UTC timestamp, tenant ID, access identity ID when known, outcome, and request ID. Include the IP address; do not collect user-agent data initially.
- Audit successful and failed logins, denied access, attempt start/submission, and access-key creation, rotation, or revocation.
- Superadmins can create tenants and assign any tenant role; tenant admins can create learner/editor identities only for tenants they administer.
- The admin page allows a superadmin or tenant admin to set an access key manually and record the person it was issued to. The database stores a salted scrypt verifier, never the plaintext key.
- The local CLI remains an optional fallback and generates a random key; its stored verifier uses the same scrypt format.

## Current implementation boundary

- Server-side login, session lookup, logout, audit events, IP-based failed-login limits, multi-tenant memberships, tenant selection, and tenant-scoped API access are implemented.
- A responsive admin page creates tenants and identities, sets a manually chosen access key, records the recipient, and assigns multiple tenant memberships/roles. Server-side checks enforce role boundaries; plaintext keys are not returned by the API or stored.
- Editors, tenant admins, and superadmins can create and duplicate test drafts, edit supported single-/multi-select questions, preview a draft, and explicitly publish immutable versions. A duplicate copies the source draft when present (otherwise its active version) into a new draft owned by the active tenant and author. Draft edits do not replace the active published version.
- The editor first selects a subject and loads only that subject's tests; archived tests are hidden unless explicitly requested. Archiving retains the prior draft/published state and immutable versions, and restore returns the test to that state. Tests with any recorded attempt cannot be deleted; attempt counts are retained on test records even when expired attempt documents are removed by TTL. Deletion of an unattempted test removes its draft and versions in a transaction and records an audit event.
- Published versions are immutable and can be browsed read-only in the editor's version history. Viewing an older version does not replace the current draft or active version.
- The editor imports JSON (`quiz-portal-tests`, schema version 1) and CSV after server-side validation and a preview step; imports create/update drafts only. JSON is canonical for future complex question shapes; CSV is limited to the currently supported simple question types. Both formats have downloadable templates.
- Editors can create print-ready test variants from published tests for one subject in the active tenant. Question pools can be sampled proportionally, evenly, or with per-test weights; variants support independent question selection and question/answer shuffling. The browser creates separate landscape A4, two-column PDFs for students and answer keys with source statistics. Student PDFs target a configurable number of questions per page side (10 by default), fit the question font to the target density and content, and use 10 mm margins on all sides. Extra pages are added when a long question cannot fit at the minimum readable font. Shared question sets show statistics once; independently selected sets show a clearly grouped section per variant. Source questions are fetched from the existing tenant-scoped export API, so this adds no Vercel Function.
- Existing SHA-256 access-key verifiers remain compatible and upgrade to scrypt after successful login. The tenant migration script has a dry-run mode; applying it is a separate, explicit operator action.
- The responsive login UI, authenticated tenant-scoped catalog, on-demand learning answer reveal, server-selected quiz attempts, server-side grading, per-identity attempt history, and attempt audit events are implemented.
- The browser no longer imports JSON test files. The legacy import completed for test bank `edutests-bsu`; Atlas verification confirmed 28 published tests, 510 questions, and 28 versions.
- The owner has manually checked the local portal flow and reports that it appears to work. Vercel Production network access to Atlas has not been configured or verified.
- The current importer supports legacy single-select and multi-select questions. Future question formats need a versioned schema and corresponding server-side display/scoring support before import.
- Automated test infrastructure remains deferred: adopt Vitest and run the test suite plus build in CI on pull requests. Add integration coverage for editor draft creation and MongoDB transactions against a disposable replica set; do not run these writes against Production. Existing `check:*` scripts remain manual checks until then.
- Identity editing/revocation, additional complex question formats/scoring, and Atlas Production network access remain future work. Do not deploy Production as a protected portal until the migration has been reviewed and Vercel-to-Atlas Production connectivity is verified.

## Likely data groups

- Tenants and access identities / grants
- Test banks and immutable published test versions
- Attempts and submitted responses, associated with the exact test version
- Append-only audit events for authentication, access decisions, and important user actions

## Initial isolation rule

Tenants may share a test bank, but each test is owned by one tenant. A tenant cannot see another tenant's tests, attempts, or audit records. Any cross-tenant access or reporting would require a separate explicit decision and authorization rule.
