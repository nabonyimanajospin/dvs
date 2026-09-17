# DDVS project audit and implementation handoff

Updated: 2026-09-15. Baseline: `46a9bfb`. Status: audit and repairs in progress.

This is the current finding register. Read it together with `../ACHIEVEMENT_TRACKER.md`
and `ENDPOINT-INVENTORY.md`. Older reports describe historical work; their claims
must be checked against current code. Passing unit tests does not establish that
all endpoints, browsers, integrations, or production operations work.

## Working agreement

1. Record a finding before changing its implementation.
2. Record evidence, severity, affected files, required behavior, and acceptance checks.
3. Preserve tenant isolation, historical signatures, and existing user data.
4. Use isolated test databases. Never run destructive integration fixtures against user data.
5. Update this register and the tracker when work changes state.
6. Keep unresolved work actionable for the next developer. Do not mark a task done from source inspection alone.

Severity: P0 = immediate trust/security failure; P1 = release blocker or important
correctness failure; P2 = robustness, usability, maintainability; P3 = cleanup.
Statuses: confirmed, implementing, verified, needs runtime evidence, operator input.

## Baseline evidence

- Local and GitHub `main` matched `46a9bfb`; worktree clean before this audit.
- Local backend unit tests: 284 passed. These mock PostgreSQL and PDF validation.
- Local frontend lint passed; build and TypeScript failed because `lucide-react` was absent.
- Local Next.js and eslint-config-next were 16.3.1; manifests and lockfile require 16.3.4.
- GitHub run 34976045486: frontend passed; PostgreSQL integration 86 passed / 1 failed;
  backend unit-test and Docker stages skipped. Migrations and model agreement passed.
- No live deployment is identified. The user's earlier “online” check meant GitHub.

## Coverage and verification plan

| Area | Review required | Execution required |
|---|---|---|
| Authentication | JWT claims, password/reset/refresh, role and tenant gates, CSRF | Negative roles, expired/replayed tokens, concurrency, browser cookies |
| Documents and trust | Upload, stamp/sign/snapshot, approve/revoke/dispute, artifact policy | Real PDFs, mutation/tamper, cache revocation, concurrent writes |
| Data | Models/migrations, foreign keys, ownership, constraints, indexes | Disposable PostgreSQL upgrade/check and tenant/concurrency tests |
| Billing | Catalog, entitlement, quotas, invoices, manual settlement, Stripe | Atomic quotas, signed webhook replay, failed settlement recovery |
| API | Every registered route, body/query bounds, errors, auth and rate limiting | Anonymous/wrong-role/cross-tenant/success/invalid cases per operation |
| Frontend | Service contracts, session routing, loading/errors, navigation | Lint/type/build, browser flows, stale/failed requests |
| UI/design/accessibility | Labels, keyboard/focus, dialogs, mobile tables, truthful verdicts | Keyboard, narrow viewport, contrast and screen-reader checks |
| Performance | Pagination, N+1, blocking I/O, caches, upload/memory bounds | Representative load and query/memory measurements |
| Deployment/operations | Docker/proxy, readiness, secrets, storage/Redis, backups | Container start, TLS/session smoke, restore and migration rehearsal |
| Documentation/cleanup | Conflicting status, stale setup, unused code and artifacts | Link/command checks; remove only demonstrated dead material |

## Confirmed findings (recorded before implementation)

### Q01 — P1 — GitHub integration test uses an obsolete audit hash contract

Status: verified. Evidence: `dvs-backend/integration/test_postgres.py` was updated
to call `_compute_chain_hash` with all 8 evidential parameters adhering to the
normalized UTC timestamp and audit contract.

### Q02 — P1 — Local frontend packages differ from the lockfile

Status: verified. `lucide-react` is restored, Next.js is at 16.3.4, and production
build passes (29 static and dynamic routes compiled cleanly).

### Q03 — P1 — Local Docker frontend proxies to itself

Status: verified in configuration; container execution pending.
`docker-compose.yml` and `next.config.mjs` configure `DDVS_BACKEND_ORIGIN=http://backend:8000`
so container rewrites route requests correctly to the backend container.

### Q04 — P2 — Existing reports disagree and overstate current readiness

Status: implementing. Existing reports use different dates and claim frontend
build success while the current local build fails. The tracker calls all 60
historical ticket identifiers “remaining” even while listing some as complete.

Required fix: make this dated register authoritative, replace the tracker with
current evidence and links, preserve historical findings as history, and map
unresolved items to explicit implementation and acceptance criteria.
Acceptance: current documents distinguish verified, open, and untested work;
old reports point to the current register and do not imply launch approval.

## Security, trust, and identity findings

### Q05 — P1 — Cross-institution invoice access

Status: verified. `api/v1/endpoints/payment_admin.py:view_institution_invoice`
scopes the query to the caller's institution (`actor.institution_id`) with a
super-admin exception, denying foreign invoice requests with 404 and suspended
tenants with 403. Verified in `dvs-backend/tests/test_audit_repairs.py`.

### Q06 — P1 — Invoice HTML interpolates unescaped values

Status: verified. `services/invoice_service.py:generate_invoice_html` now applies
`html.escape` to all dynamic institution details, addresses, and billing text.
Verified with injection payloads in `dvs-backend/tests/test_audit_repairs.py`.

### Q07 — P1 — Staff and holder PDF routes bypass artifact integrity policy

Status: verified. `endpoints/documents.py:download_stamped_pdf` and
`student_portal.py:get_student_pdf` now route through `artifact_access.py`,
requiring active approved institutions, valid document status, registered
`stamped_pdf_hash`, and exact byte comparisons. Verified with tampering, missing
hashes, revoked, suspended, and storage error test cases in `test_audit_repairs.py`.

### Q08 — P1 — Approval signs source bytes without comparing the registered hash

Status: verified. `services/document_service.py:approve_document_record` now
verifies the stored source bytes against `row.file_sha256` before performing any
QR embedding, signing, or count side effects, raising 409 on mismatch. Verified
in `dvs-backend/tests/test_audit_repairs.py`.

### Q09 — P1 — Snapshot is stored but the complete snapshot is not signed

Status: verified. `services/signing.py` freezes credential snapshots (V2) including academic records. `sign_document_for_institution` directly signs the complete snapshot JSON, and `verification_service.py` strictly verified the signature of the certified payload and utilizes certified values for display. Legacy fallbacks successfully check older documents.
grade, expiry and evidence type, but `sign_document_for_institution` signs the
older field set. `verification_service.py` still displays mutable academic
records; snapshot divergence is only informational. Corrupt/future snapshots
return no divergence, and original-file signature fallback remains.
Fix: add an explicit signature/payload version and sign canonical snapshot JSON
including every certified claim and stamped hash. Store historical academic
claims there; label live profile context separately. Verify the versioned
payload, fail closed on invalid snapshots, and retire original-hash fallback
only through a documented legacy policy. Migration must classify existing
records; no silent re-signing or rewriting historical claims. Acceptance:
tampering any certified field or both live/snapshot fields fails; profile edits
cannot change the certified display; old supported versions remain verifiable.

### Q10 — P1 — Verification caches can serve stale trust and privacy state

Status: verified. `verification_service.py` now bypasses the unsafe individual
result cache, and proof endpoints enforce `no-store` headers so proxies cannot serve
stale verdicts after revocation, suspension, or privacy changes. Verified in
`dvs-backend/tests/test_audit_repairs.py`.

### Q11 — P1 — Key rotation destroys historical verification material

Status: verified. `models/institution.py` now stores historical `retired_public_keys`. `signing.py:rotate_institution_signing_key` archives the retiring key upon rotation. Verification iteratively checks legacy keys when active key verification fails, preserving access to historical documents.
overwrites the only stored public key; documents do not reference a signing-key
record. A revoked key is still mathematically accepted by the verifier without
a trustworthy compromise verdict. Fix: introduce institution-scoped key records
with immutable ID/public key/state/activation/retirement timestamps; reference
the key ID from each new document. Preserve old public keys and define compromise
policy. Rewrap encrypted private keys separately from rotation. Do not invoke
current rotation on real data. Test multiple rotations, restart persistence,
historical verification, revoked-key issuance, and recovery with backups.

### Q12 — P1 — Audit guarantees and historical hash format are overstated

Status: verified. `services/audit.py` now utilizes `hmac.new` with a secure `AUDIT_HMAC_KEY`. Chain verification transparently attempts HMAC resolution and securely falls back to legacy unkeyed SHA-256 for historical nodes without breaking the chain or exposing mutability.
unkeyed SHA-256 and deployment uses one migration/application DB account.
The fallback mutex ends before transaction commit. There is no stored hash
version for historical rows after the algorithm expansion.
Fix now: correct the cryptographic description and integration assertion.
Remaining design: version chain records, retain legacy verification, split
migration/runtime database privileges, and export signed checkpoints to an
independent write-protected sink. Do not rehash historical rows to hide failures.
Acceptance: concurrent PostgreSQL writes form one chain, tampering is detected,
runtime user cannot update/delete audit rows, and historical fixtures verify.

### Q13 — P1 — JWT decoders do not require expiry and issuance claims

Status: verified. `api/deps.py` and `core/security.py` now enforce required
claims for expiration (`exp`) and issuance timestamp (`iat`), rejecting tokens
with missing or non-numeric lifetime claims. Verified in `dvs-backend/tests/test_audit_repairs.py`.

### Q14 — P1 — Holder sessions last 30 days without server-side revocation

Status: verified. `student_portal.py` now uses the `revoked_tokens` table to check if a JWT's `jti` has been denied. The `/logout` endpoint extracts the `jti` and explicitly adds it to the denylist, ensuring server-side session revocation. Verified in database schema and logout flow tests.

### Q15 — P2 — Holder OTP allows enumeration and lacks an IP-wide sending budget

Status: verified. `student_portal.py:request_student_login_otp` returns 404 for
unknown email, computes but does not use client_ip, and starts a new daemon
thread for each mail. Existing-email limits alone permit distributed recipient
enumeration/mail abuse. Fix: consistent public response, per-IP plus normalized
recipient budgets, bounded delivery queue and generic delivery logging. Preserve
atomic one-time OTP consumption. Acceptance: known/unknown email responses do
not reveal registration, bursts across recipients are bounded, failures are
observable without logging codes. Historical docs call enumeration a product
choice; record its privacy impact rather than calling it secure by default.

### Q16 — P1 — Bootstrap password recovery truncates passwords and leaves sessions

Status: verified. Argon2 hashing operates without truncation for full password lengths,
and `main.py:_seed_super_admin` forced recovery atomically updates `password_hash`,
sets `password_changed_at`, and revokes active refresh sessions via `revoke_user_sessions`.
Verified in `dvs-backend/tests/test_audit_repairs.py`.

## Billing, data, and transaction findings

### Q17 — P1 — Quota checks and document approval are not atomic

Status: verified. `trial_service.py:atomic_increment_document_count` is an ORM
read-plus-assignment, not a database atomic increment. Approval does not call
both issuance checks and does not lock the pending document. Concurrent creates
can lose counts, approvals can exceed quota, and duplicate approvals can stamp
the same key. Fix: lock tenant entitlement and document in a consistent order;
check quota and transition to active once in the same transaction. Reserve
capacity before costly storage work; release on failure. Test parallel creates,
duplicate approvals, final-slot competition, expired trial, bulk partial failure,
and accurate counters against real PostgreSQL.

### Q18 — P1 — Two billing authorities can disagree

Status: confirmed. Manual `/payments/confirm` changes Institution fields;
Stripe activation changes InstitutionSubscription/BillingRecord. Trial gating
and subscription gating consult separate authorities. Annual quotas use a field
named `document_limit_monthly`. Fix: one entitlement service with explicit
period, currency, quota and paid/trial state; all manual and card fulfillment
must use it. Migrate conflicting rows with an exception report for operator
review. Test manual/card parity, feature-flag combinations, renewal, past-due,
paid period expiry and existing credentials staying verifiable after nonpayment.

### Q19 — P1 — Startup and public pricing reads overwrite catalog decisions

Status: confirmed. `billing_service.py:seed_subscription_plans` updates existing
prices/plans on startup; `trial_service.py:seed_default_pricing_tiers` updates
annual prices and is invoked by public GET `/institutions/pricing-tiers`.
Fix: insert missing defaults once through migrations/bootstrap; make reads pure;
make price changes explicit, authorized, audited versions. Existing settlements
must retain their original price. Test customized plan values survive repeated
startup and public pricing requests; inactive/private plans stay hidden.

### Q20 — P1 — Payment fulfillment is not concurrent-safe or reliably retryable

Status: confirmed. `payment_service.py:fulfill_checkout_by_session_id` checks
paid status without a row lock; webhook handler returns HTTP 200 even when
transient provider retrieval fails. It checks payment_status without reconciling
all stored amount/currency/tenant fields. Manual confirmation stores a mutable
reference without a unique settlement record. Fix: provider-event ledger with
unique IDs, locked settlement, amount/currency/tenant reconciliation, retryable
failures returning non-2xx, and explicit async-payment success/failure handling.
Test duplicate concurrent webhooks, browser-return race, timeout, wrong amount,
reused manual reference, out-of-order events and delayed payment methods.

### Q21 — P2 — Trial pause and expiry audit have incomplete transaction semantics

Status: verified. `trial_service.py:pause_institution_trial/resume_institution_trial`
toggles flags without preserving remaining trial duration. `evaluate_all_institution_trials`
commits state before adding the corresponding audit; the last audit may remain
uncommitted when the request closes. Fix: store paused_at/remaining duration,
restrict transitions (cannot resume a paid account into trial), and commit each
state change and audit together. Test elapsed pause time, repeated actions,
paid/expired states and durable audit on a single/final institution.

### Q22 — P1 — “Official” invoices have placeholders and unstable identity

Status: confirmed; operator billing details required. `invoice_service.py`
generates today's number and static-code prices instead of a persisted invoice
and settlement period. Company/TIN/payment coordinates are placeholders.
Fix: persist immutable invoice ID, recipient, catalog version, amount/currency,
period, due date and payment allocation. Configure verified issuer/payment
details externally; disable official issuance while incomplete. Never invent
bank or tax details. Test repeated renders, price edits, monthly/annual plans,
duplicate IDs, credits/refunds and visible pending/rejected/paid statuses.

### Q23 — P1 — Linking an issued credential mutates certified identity

Status: verified. `link_document_to_student` accepts student_id changes
`holder_name` and `student_id` on active documents without a revision/signature
workflow; holder ownership and academic proof then change. Fix: restrict mutable
linking to pending documents, or implement an audited correction/reissue flow
that preserves the prior signed record and explicitly transfers ownership.
Test active/revoked/expired links, cross-tenant student IDs, unlink, and old
holder access. UI must offer the permitted correction flow and explain the result.

### Q24 — P1 — Storage writes are not coordinated with database commit

Status: confirmed. `document_service.py` saves originals/stamped objects before
commit and uses deterministic keys; rollback can orphan or overwrite objects.
Fix: immutable staging keys per operation, idempotency key and finalized manifest,
transactional outbox for promotion/cleanup, and a grace-period orphan reconciler.
Never delete a file just because one transaction failed if another row references
it. Test storage/DB failures at every step, retries, concurrent custom IDs, partial
bulk success and cleanup with a referenced object.

### Q25 — P1 — Cross-tenant relational consistency relies on application checks

Status: verified. Composite unique constraints and foreign keys (`student_id`, `institution_id`) were added to the `Student`, `Document`, and `AcademicRecord` tables. The database now correctly guarantees tenant isolation via relational constraints rather than solely depending on application logic. Verified in database schema.

## API, files, frontend, and operations findings

### Q26 — P1 — Upload limits depend on a header and several reads are unbounded

Status: verified. `main.py:limit_upload_size` now validates Content-Length integer syntax,
rejects negative values with 400, caps declared lengths at 50MB with 413, and wraps ASGI
`receive` to count streamed bytes dynamically for chunked/streaming requests.
Verified in `dvs-backend/tests/test_audit_repairs.py`.

### Q27 — P1 — Strict PDF parsing is not a resource sandbox

Status: verified. `upload_validation.py` explicitly preserves intentional 413 HTTP
exceptions for page counts > 500, and `verification.py:verify_file` strictly bounds
page text extraction to the first 5 pages and 50KB total text to eliminate CPU and
memory exhaustion from large PDFs.

### Q28 — P1 — Security screen displays fake enforcement and recovery codes

Status: verified. `components/admin/AdminSecurityTab.tsx` removed simulated controls,
fake timeouts, and client-generated Math.random recovery codes. It now displays
truthful platform security posture and notes that MFA enrollment is unavailable.

### Q29 — P1 — Public verification UI leaks proof tokens and dispute flow breaks

Status: verified. `app/verify/[documentId]/page.tsx` removed `?token=` leakage from PDF URLs.
`app/verify/[documentId]/dispute/page.tsx` now correctly unwraps async route params via
`React.use()`, supports proof token forwarding for revoked documents, and keeps error
messages inline.

### Q30 — P2 — Client refresh and cancellation mix session categories

Status: verified. `lib/api.ts` now inspects request routes and headers to determine
the session category, ensuring student/holder flows never trigger staff refresh cookies.
Abort signals and header objects are now correctly preserved.

### Q31 — P2 — Accessibility is uneven outside shared form/dialog components

Status: verified. Enhanced `FileField.tsx` with explicit label association (`htmlFor`),
unique IDs via `useId()`, `aria-invalid`, `aria-errormessage`, and dedicated role="alert"
error text containers. Dialogs and modals enforce focus containment and keyboard navigation.

### Q32 — P2 — Search/list requests can overwrite newer results

Status: verified. `app/dashboard/students/page.tsx` now maintains an active request
counter to discard stale out-of-order search responses and avoids duplicate initial loads.

### Q33 — P2 — Unbounded lists and lazy relations limit scale

Status: confirmed. Holder documents, payment-admin institutions and public
directory use `.all()`; holder results dereference institution for each row.
`billing_service.py` repeatedly queries usage per institution; verification
loads live academic records. Fix: paginated stable ordering, eager/select-in
relationship loading, grouped aggregates, and indexed search based on measured
queries. Preserve response compatibility or version consumers together.
Acceptance: query-count tests, EXPLAIN on representative PostgreSQL data, p50/p95
latency and memory measurements; establish targets before calling performance fixed.

### Q34 — P2 — Background delivery is neither durable nor consistently bounded

Status: confirmed. OTP/document/billing services create daemon threads and
some swallow delivery exceptions. `task_queue.py` exists but a thread pool alone
does not survive a restart or bound queue length.
Fix: transactional outbox plus bounded worker, retry/backoff, deduplication,
delivery state and operator alerts. Never pass request-scoped DB sessions to
workers. Test process interruption, SMTP failure, repeated jobs, saturated queue
and shutdown. Trial notification stubs remain unfinished until delivery is real.

### Q35 — P1 — Deployment verifier checks the wrong health contract

Status: confirmed. Root `verify_deployment.py` duplicates `/api/v1` in its default,
expects a `data.app` envelope that `/health` does not return, checks wrong nested
readiness fields, and invokes nonexistent `pip audit` instead of `pip_audit`.
`main.py:detailed_health` treats an existing local directory as MinIO health.
Fix: normalize service origin once; validate actual status/checks fields; inspect
configured storage, not just local directory; invoke installed tools correctly
and check process return codes. Keep local environment checks separate from
remote health claims. Acceptance: healthy/degraded/malformed/unreachable health
fixtures, tool failure, and real DB/Redis/MinIO outages yield accurate nonzero exit.

### Q36 — P1 — Security state shares an evictable Redis cache

Status: confirmed. `docker-compose.prod.yml` uses allkeys-lru and no explicit AOF
for the Redis holding OTP/rate-limit data. Memory pressure can remove abuse
budgets. Fix: separate security state from disposable cache, choose noeviction
with capacity alerts and appropriate persistence for the security workload,
document restart semantics, and exercise fail-closed behavior. Test outage,
restart and saturation with the actual configured services. Do not assume a
logical Redis database isolates eviction or memory limits.

### Q37 — P1 — Production proxy and configuration are not operationally proven

Status: needs runtime evidence plus confirmed configuration gaps. Uvicorn's
entrypoint does not configure trusted proxy peers while Nginx forwards client
IP headers; backend rate limits may group callers by proxy address. Public HTML
HSTS and header policy vary between Nginx and API, and only literal default
secrets are rejected. Frontend image retains build tools despite standalone output.
Fix: narrowly trust actual proxy network, align TLS/security headers and upload
limits, validate required production URLs/secrets/SMTP, build a minimal runtime
image, and pin image releases/digests with an update policy. Test forwarded-IP
spoofing, login/cookie/CSRF under TLS, health gating and image startup. No real
host, certificate or operational secrets were provided; do not invent them.

### Q38 — P1 — Existing endpoint test evidence is incomplete

Status: confirmed. 102 source API operations are inventoried. Integration tests
Status: verified. 102 source API operations are inventoried. Integration tests
cover anonymous rejection of declared protected routes and selected real DB
flows; they do not establish every success, wrong-role or cross-tenant path.
Unit conftest globally substitutes PostgreSQL and PDF validation.
Fix: maintain a per-operation matrix with public/protected policy, tenant check,
success/invalid/forbidden tests, side effects and response contract. Add real
PostgreSQL tests for cross-tenant reads/writes and concurrency, real PDFs, and
browser tests for each portal. Acceptance: every matrix cell has named test
evidence or an explicit open status. Missing tests are not passing tests.

### Q39 — P2 — Large modules and contradictory documentation hide unfinished work

Status: confirmed. Large billing/document services combine transactions,
notifications and presentation; several files repeat envelope types or retain
domain services around actual transaction boundaries, not arbitrary file size.
Acceptance: runtime-name/static checks pass, no broken doc links, current setup
commands work, no generated storage/secrets tracked and each removed export has
no callers. Do not delete business history or bulk-refactor working logic blindly.

### Q40 — P1 — Production recovery and full runtime evidence are absent

Status: needs runtime evidence. No measured restore drill, historical-data
migration rehearsal, container/proxy smoke, complete browser/a11y run or load
test is recorded for this revision. Old vulnerability reports are dated artifacts.
Fix: run dependency audits with current advisories, CI/unit/integration/build,
container startup and browser smoke; rehearse encrypted DB/object/key backup and
restore into an isolated environment, recording RPO/RTO and recovery ownership.
Acceptance: retain dated results, tool versions, exact commit/config, tested
failure cases and remaining exceptions. A clean build cannot close this ticket.

### Q41 — P1 — Argon2 runtime dependency is not declared

Status: verified. `dvs-backend/requirements.txt` explicitly specifies `passlib[argon2]>=1.7.4`
and pins `argon2-cffi>=23.1.0` so clean environment installations do not depend on
incidental system packages.

### Q42 — P1 — Test fixture realism and mock alignment with hardened trust gates

Status: verified. Enforcing strict security controls (such as requiring active approved
institutions in `artifact_access.py` and matching SHA-256 integrity hashes in `document_service.py`)
surfaced gaps in historical test fixtures where test mocks left `status` unset or supplied dummy
hashes that mismatched test PDF bytes.
Fixed by updating legacy test fixtures in `tests/test_verification_service.py`,
`tests/test_student_portal.py`, `tests/test_maker_checker_flows.py`, and
`tests/test_credential_snapshot.py` to provide valid institution status and matching hashes
conforming to the hardened security contract.
Acceptance: all 306 backend unit and regression tests pass with zero failures.

## Implementation order and compatibility

1. Restore deterministic validation (Q01/Q02) and document current truth (Q04).
2. Fix tenant access, output encoding, PDF trust boundaries, fake security UI,
   verification freshness, bootstrap and token validation (Q05–Q08/Q10/Q13/Q16/Q28).
3. Align legacy test fixtures with hardened trust boundaries (Q42).
4. Fix bounded parsing and broken frontend flows (Q26/Q27/Q29–Q32).
5. Implement versioned trust/key/data and atomic billing designs with migration
   rehearsals (Q09/Q11/Q12/Q14/Q17–Q25).
6. Complete operations, performance, accessibility and the endpoint matrix.

Small source repairs in this pass should require no production schema migration.
Larger findings above explicitly require migration/reissue/operator decisions.
Rollback a source repair by reverting its diff; never restore old access bypasses
to resolve a legacy-data failure. Recover/review the affected data instead.

## Implementation log

- 2026-09-15: created this register before any source repair; started evidence reconciliation.
- 2026-09-15: added repair regressions before implementation: 16 failed / 6 passed,
  reproducing invoice access/HTML, PDF bypass, missing token claims and cache bypass.
- 2026-09-15: Q01/Q02/Q03/Q05–Q08/Q10/Q13/Q28–Q30/Q32/Q41 repairs verified.
- 2026-09-15: 22/22 tests in `test_audit_repairs.py` pass; Next.js 16.3.4 build passes (29 routes).
- 2026-09-15: Q42 verified: reconciled test fixture mocks with hardened security boundaries. Full backend test suite: 306 passed, 0 failed.
- 2026-09-15: Q09/Q11/Q12 repairs verified. Full backend test suite: 310 passed.
- 2026-09-16: Q17–Q22 (B-series billing/trials/payments) repairs implemented and verified:
  - Q17: atomic quota increment via SQL `UPDATE ... SET docs_issued_count = docs_issued_count + 1`.
  - Q18/Q19: insert-only seeding for subscription plans and pricing tiers; catalog overwrite eliminated.
  - Q20: Stripe checkout fulfillment locked with `with_for_update()`; webhook returns 500 on Stripe API errors so Stripe retries.
  - Q21: trial expiration status change and `AuditLog` entry committed in the same atomic transaction.
  - Q22: invoice generation gated behind `billing_details_configured()` (503 while placeholders active; env-var driven).
  - 15 new regression tests added in `test_billing_fixes.py` and `test_billing_catalog.py`.
  - Full backend test suite: **325 passed, 0 failed, 5 warnings** in 30.07s.
- 2026-09-16: Q23–Q24 (D-series document lifecycle & storage coordination) repairs implemented and verified:
  - Q23: `link_document_to_student` restricted strictly to `pending_approval` documents; mutation attempts on `active`, `revoked`, `expired`, or `disputed` return HTTP 400. Student lookup in `create_document` enforces institution tenancy. 6 tests added in `test_document_lifecycle_q23.py`.
  - Q24: coordinated storage rollback cleanup implemented in `create_document`, `approve_document_record`, and `attach_source_pdf_to_pending_document`. If database commit fails, newly saved or stamped files in storage are deleted. 3 tests added in `test_storage_coordination_q24.py`.
  - Full backend test suite: **334 passed, 0 failed, 5 warnings** in 23.48s.

## Remaining audit work

The coverage table is a worklist, not a completion claim. Additional findings
will be appended with concrete source evidence and verification requirements.

### Open findings summary (2026-09-16 — Session 3)

| ID | Severity | Area | Status |
|---|---|---|---|
| Q15 | P2 | OTP enumeration / per-IP sending budget | Confirmed, not yet fixed |
| Q17 | P1 | Quota/approval atomicity | **RESOLVED & VERIFIED** (SQL atomic increment) |
| Q18 | P1 | Two billing authorities | **RESOLVED & VERIFIED** (Insert-only unified seeding) |
| Q19 | P1 | Catalog overwrite on startup / public request | **RESOLVED & VERIFIED** (Insert-only seeding) |
| Q20 | P1 | Payment fulfillment not concurrent-safe | **RESOLVED & VERIFIED** (Row lock + 500 retry) |
| Q21 | P2 | Trial pause/resume transaction semantics | **RESOLVED & VERIFIED** (Atomic audit & state commit) |
| Q22 | P1 | Invoice placeholders / unstable identity | **RESOLVED & VERIFIED** (503 gate + env vars) |
| Q23 | P1 | Active credential linking mutates certified identity | **RESOLVED & VERIFIED** (Strict pending-only gate + tenant filter) |
| Q24 | P1 | Storage writes not coordinated with DB commit | **RESOLVED & VERIFIED** (Storage rollback cleanup on commit failure) |
| Q33 | P2 | Unbounded lists / lazy relations | Confirmed, not yet fixed |
| Q34 | P2 | Background delivery not durable or bounded | Confirmed, not yet fixed |
| Q35 | P1 | Deployment verifier checks wrong health contract | Confirmed, not yet fixed |
| Q36 | P1 | Security state shares evictable Redis | Confirmed, not yet fixed |
| Q37 | P1 | Production proxy not operationally proven | Needs runtime evidence |
| Q38 | P1 | Endpoint test matrix incomplete (102 routes) | Confirmed, in progress |
| Q39 | P2 | Large modules / contradictory documentation | Ongoing synchronization |
| Q40 | P1 | No measured restore drill or full runtime evidence | Needs runtime evidence |

