# SaaS portal architecture notes

Status: auth, protected content APIs, first UI integration, and the legacy test import are implemented; Production connectivity remains pending.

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
- An **access identity** is a credential that authenticates with its own identifier and key, and belongs to a tenant.
- One access identity opens one test bank. Several access identities can open the same bank.
- A **test bank** is a collection of tests. It is a content concept and is not identical to a tenant; the same bank may be shared with multiple tenants.

Represent access to a bank explicitly. Shared test content does not imply shared attempts: attempts and audit records remain scoped to the tenant and access identity that created them unless cross-tenant reporting is explicitly required.

## Loading test content

- After authentication, load only the authorized catalog metadata needed to show available subjects and tests.
- Load a test's questions only after the user selects that test; do not download the full question bank on the home page or login.
- Every catalog and question request must be authorized and scoped to the access identity's grants.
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
- Initially create, rotate, and revoke access credentials with a local CLI tool; do not build a portal admin panel in the first phase.
- The local credential generator creates a 256-bit random access key, stores only its SHA-256 hash, and displays the plaintext key once.

## Current implementation boundary

- Server-side login, session lookup, logout, audit events, IP-based failed-login limits, and local identity creation are implemented. The owner created the first identity and confirmed the local `login/session/logout` check.
- The responsive login UI, authenticated catalog, on-demand learning answer reveal, server-selected quiz attempts, server-side grading, per-identity attempt history, and attempt audit events are implemented.
- The browser no longer imports JSON test files. The legacy import completed for test bank `edutests-bsu`; Atlas verification confirmed 28 published tests, 510 questions, and 28 versions.
- The owner has manually checked the local portal flow and reports that it appears to work. Vercel Production network access to Atlas has not been configured or verified.
- The current importer supports legacy single-select and multi-select questions. Future question formats need a versioned schema and corresponding server-side display/scoring support before import.
- Key rotation/revocation commands, admin CRUD/publication UI, and Atlas Production network access remain future work. Do not deploy Production as a protected portal until Vercel-to-Atlas Production connectivity is verified.

## Likely data groups

- Tenants and access identities / grants
- Test banks and immutable published test versions
- Attempts and submitted responses, associated with the exact test version
- Append-only audit events for authentication, access decisions, and important user actions

## Initial isolation rule

Tenants may share test content, but cannot see or compare other tenants' attempts or audit records. Any cross-tenant reporting would require a separate explicit decision and authorization rule.
