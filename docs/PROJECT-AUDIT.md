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

Status: confirmed. Evidence: `dvs-backend/integration/test_postgres.py:126` calls
`_compute_chain_hash` with four arguments; `app/services/audit.py` requires eight.
The latest GitHub run fails before remaining CI stages can execute.

Required fix: compute the expected chain from all stored evidential fields,
using the same explicit UTC normalization contract. Preserve the concurrent
PostgreSQL writers and independent expected-hash assertion. Do not weaken the
audit algorithm or skip the test.

Acceptance: the real PostgreSQL integration suite passes; changing actor,
timestamp, target, or metadata remains detectable; full CI runs all stages.

### Q02 — P1 — Local frontend packages differ from the lockfile

Status: confirmed. Missing `lucide-react`; Next and ESLint config are stale.
Required fix: run `npm ci` in `dvs-frontend` without changing the lockfile.
Acceptance: `npm ls --depth=0`, lint, TypeScript and production build pass.

### Q03 — P1 — Local Docker frontend proxies to itself

Status: confirmed by configuration; container execution pending.
`docker-compose.yml` only supplies `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000/api/v1`.
`next.config.mjs` uses that host for rewrites, but inside the frontend container
localhost is the frontend, not the backend.

Required fix: set `DDVS_BACKEND_ORIGIN=http://backend:8000`; use `npm ci` and a
container-owned node_modules volume to avoid mixing Windows and Linux packages.
Acceptance: compose validation, container frontend request to `/api/v1` reaches
FastAPI, and cookie-based login stays on the browser origin.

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

Status: confirmed. `api/v1/endpoints/payment_admin.py:view_institution_invoice`
allows institution administrators, then looks up any institution UUID without
matching `actor.institution_id`. Knowing another tenant's UUID exposes its invoice.
Fix: scope the query to the caller's institution, with an explicit super-admin
exception; require an active institution for institution callers. Return 404
for a foreign invoice. Test anonymous, registrar, own tenant, other tenant,
suspended tenant, and super-admin access using actual HTTP requests.

### Q06 — P1 — Invoice HTML interpolates unescaped values

Status: confirmed. `services/invoice_service.py:generate_invoice_html` inserts
institution name/code/email and billing strings directly into HTML. Stored
markup can alter the invoice and can become script execution if header policy
changes or exported HTML is opened elsewhere. CSP is additional protection,
not output encoding. Escape every dynamic text value at the HTML boundary;
keep numeric formatting numeric. Test stored HTML/event-handler payloads and
ordinary names containing ampersands. Do not rely on input sanitization alone.

### Q07 — P1 — Staff and holder PDF routes bypass artifact integrity policy

Status: confirmed. `endpoints/documents.py:download_stamped_pdf` and
`student_portal.py:get_student_pdf` read storage directly. They miss the shared
issuer/status/hash checks and convert storage outages into 404. Even the shared
`artifact_access.py:_read_pdf_bytes` accepts a missing registered stamped hash.
Fix: route all three audiences through a shared gate with explicit staff tenant
or authenticated holder identity. Require a registered stamped hash and compare
actual bytes. Holder ownership must not imply public PDF permission. Deny
revoked/disputed/pending/expired or inactive-issuer artifacts under the current
policy. Test valid, mismatched/missing hash, wrong holder/tenant, all statuses,
storage outage, private-public policy, and no-store responses.

### Q08 — P1 — Approval signs source bytes without comparing the registered hash

Status: confirmed. `services/document_service.py:approve_document_record` reads
the original object and stamps it without comparing `file_sha256`. Replacing
the stored pending PDF can promote different bytes into a signed credential.
Fix: require the original hash, verify bytes before any stamp/sign/count side
effect, and return 409 on mismatch and 503 on storage outage. Retain real PDF
validation. Test that a changed/missing original cannot trigger signing or
quota changes. Existing hashless pending rows need an explicit attach/review
workflow; never silently backfill trust from storage contents.

### Q09 — P1 — Snapshot is stored but the complete snapshot is not signed

Status: confirmed; larger migration required. `services/signing.py` freezes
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

Status: confirmed. `verification_service.py:_cached_result_still_authoritative`
maps `str(DocumentStatus)` against plain strings and only checks status and
suspension, not expiry, public-PDF/privacy, signatures, or related claims.
Anonymous verification responses permit shared caching, so a proxy need not
contact the authoritative checks at all. Stored-file integrity has a 24-hour TTL.
Fix: use no-store for individual proof/verdict responses and bypass the unsafe
result cache until a complete version key is designed. Preserve aggregate-count
caches separately. Fresh proof must require approved issuer state. Define file
integrity freshness honestly and retain an unconditional byte check at download.
Test warm-cache revocation, suspension, expiry, privacy changes and deleted rows.

### Q11 — P1 — Key rotation destroys historical verification material

Status: confirmed; schema work required. `signing.py:rotate_institution_signing_key`
overwrites the only stored public key; documents do not reference a signing-key
record. A revoked key is still mathematically accepted by the verifier without
a trustworthy compromise verdict. Fix: introduce institution-scoped key records
with immutable ID/public key/state/activation/retirement timestamps; reference
the key ID from each new document. Preserve old public keys and define compromise
policy. Rewrap encrypted private keys separately from rotation. Do not invoke
current rotation on real data. Test multiple rotations, restart persistence,
historical verification, revoked-key issuance, and recovery with backups.

### Q12 — P1 — Audit guarantees and historical hash format are overstated

Status: confirmed. `services/audit.py` says HMAC and append-only, but uses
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

Status: confirmed. `api/deps.py` and `endpoints/auth.py` call `jwt.decode`
without requiring exp/iat; dependency checks vary by portal. A correctly signed
malformed/legacy token may bypass the intended lifetime, and malformed claims
must never become 500s. Fix: share a decoder requiring exp/iat/sub and the exact
token category; validate finite numeric dates, subject shape and allowed clock
skew. Apply it to staff, holder and refresh paths. Test missing/invalid/future
claims, expired tokens and refresh-as-access. Preserve correctly issued tokens.

### Q14 — P1 — Holder sessions last 30 days without server-side revocation

Status: confirmed. `student_portal.py` issues a 30-day access JWT and logout
only clears cookies. Ownership uses `holder_email OR linked Student.email`, so
profile relinking can grant a second identity access. Fix: stable holder/session
IDs, short access lifetime, rotating refresh family, revocation on logout and
ownership/contact transfer. Migrate with forced holder reauthentication; do not
silently infer ownership from changed email. Test old-token replay, transferred
email/profile, coexistence with staff login, and revoked/suspended documents.

### Q15 — P2 — Holder OTP allows enumeration and lacks an IP-wide sending budget

Status: confirmed. `student_portal.py:request_student_login_otp` returns 404 for
unknown email, computes but does not use client_ip, and starts a new daemon
thread for each mail. Existing-email limits alone permit distributed recipient
enumeration/mail abuse. Fix: consistent public response, per-IP plus normalized
recipient budgets, bounded delivery queue and generic delivery logging. Preserve
atomic one-time OTP consumption. Acceptance: known/unknown email responses do
not reveal registration, bursts across recipients are bounded, failures are
observable without logging codes. Historical docs call enumeration a product
choice; record its privacy impact rather than calling it secure by default.

### Q16 — P1 — Bootstrap password recovery truncates passwords and leaves sessions

Status: confirmed. `main.py:_seed_super_admin` still slices passwords to 72
characters despite Argon2 migration. Forced reset changes the hash but not
`password_changed_at` or refresh sessions. Fix: hash the entire configured
password and revoke existing sessions/set the change timestamp atomically on
forced recovery. Test long passwords and rejection of pre-recovery access and
refresh tokens. Never log or write recovery credentials to tracked files.

## Billing, data, and transaction findings

### Q17 — P1 — Quota checks and document approval are not atomic

Status: confirmed. `trial_service.py:atomic_increment_document_count` is an ORM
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

Status: confirmed. `trial_service.py:pause_institution_trial/resume_institution_trial`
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

Status: confirmed. `documents.py:link_document_to_student` can change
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

Status: confirmed by models. Document.student_id and AcademicRecord.student_id
have single-column foreign keys while institution_id is separately stored.
The DB can accept mismatched tenants. Duplicate credential checks are queries,
not all backed by uniqueness constraints. Fix: data audit first, then appropriate
composite unique/foreign-key constraints and an explicit credential/revision
identity. Preserve legitimate repeat credentials; do not invent a unique key
from names. Test direct invalid inserts, duplicate races, migration of dirty
historical fixtures, and rollback on a disposable copy.

## API, files, frontend, and operations findings

### Q26 — P1 — Upload limits depend on a header and several reads are unbounded

Status: confirmed. `main.py:limit_upload_size` calls int(Content-Length)
without handling invalid values and does not count streamed bytes. Bulk student
and document handlers read full CSV/ZIP inputs. Proxy allows 20 MB while file
verification allows 25 MB, excluding multipart overhead.
Fix: validate length syntax and count bytes in ASGI receive; bound per-file
reads and UTF-8 decoding before parsing; align proxy/request/file limits and
return the standard 413/400 envelope. Acceptance: missing/chunked/false/invalid
length, over-limit CSV/ZIP and malformed UTF-8 are bounded and never 500.

### Q27 — P1 — Strict PDF parsing is not a resource sandbox

Status: confirmed. `upload_validation.py` parses inside API workers and catches
its own 413 page-limit exception into 400. `verification.py:verify_file` extracts
all pages' text. Compressed content can exceed byte/page expectations.
Fix now: preserve intentional HTTP errors. Remaining: isolate parse/stamp/text
work with CPU, wall-time, memory, decompressed-text limits; normalize/reject active
PDF content according to a documented policy; return recoverable errors. Test
valid real PDFs, encrypted/corrupt/zero-page/501-page documents, oversized streams,
timeout and worker crash. Mocked validator tests cannot close this finding.

### Q28 — P1 — Security screen displays fake enforcement and recovery codes

Status: confirmed. `components/admin/AdminSecurityTab.tsx` defaults MFA to true,
uses local state for enforcement/timeouts and Math.random for codes; no API
persists or validates them. Fix now: remove simulated controls/codes and show
the actual supported capabilities and MFA unavailability. Full MFA requires
server-side enrollment/challenge/recovery, rate limits, audited changes and
hashed single-use recovery codes. Acceptance: UI never claims a setting was
saved or MFA enforced without a successful authoritative API result.

### Q29 — P1 — Public verification UI leaks proof tokens and dispute flow breaks

Status: confirmed. `app/verify/[documentId]/page.tsx` adds `?token=` to the PDF
URL despite cookie-based PDF authorization. The dispute page reads params
synchronously, contrary to Next 16's Promise contract. Revoked verification
results omit the proof token needed by the dispute API. Errors replace the
entire form rather than letting the user correct/retry.
Fix: remove tokens from PDF URLs; unwrap params with React use (or useParams);
deliver required dispute authorization through a bounded, documented mechanism;
keep recoverable submit errors inline. Test revoked PIN/OTP unlock -> dispute,
reload, invalid email, expired proof and PDF requests with no token query.

### Q30 — P2 — Client refresh and cancellation mix session categories

Status: confirmed. `lib/api.ts:apiFetchWithAuth` attempts staff refresh even for
holder routes. Caller cancellation is reported as timeout; abort listeners are
not removed; Headers/tuple headers are cast to an object.
Fix: derive session category from requested route/header; holders reauthenticate
without touching staff refresh cookies. Preserve AbortError for caller cancel,
remove listeners, and construct Headers correctly. Test simultaneous staff/holder
requests, failed refresh, explicit cancellation vs timer, headers forms and
cross-tab refresh/logout. Keep cross-tab coordination as a separate tracked
requirement until browser execution proves it.

### Q31 — P2 — Accessibility is uneven outside shared form/dialog components

Status: confirmed by source; full browser audit pending. TextField and
ConfirmDialog have useful semantics, but `FileField` lacks label association;
PricingSelectionModal and admin billing overlays use generic divs without modal
focus handling. OTP inputs use placeholder-only identification; some icon-only
buttons lack names. Fix: unique IDs/labels/descriptions, native modal dialog or
equivalent focus trap/restore, Escape, named controls and status announcements.
Acceptance: keyboard-only complete flows at 320/375/768 px, 200% zoom, screen-reader
labels, contrast checks and no hidden essential actions. Preserve established
visual tokens; a wholesale redesign is not needed to correct these defects.

### Q32 — P2 — Search/list requests can overwrite newer results

Status: confirmed. `app/dashboard/students/page.tsx` performs two initial loads
and accepts every response regardless of request order. Similar list loaders
need the same review. Fix: a request sequence or AbortController, one initial
load, and loading/error states tied to the latest request. Test a slow earlier
query resolving after a later query, page navigation, unmount and network loss.
Do not show an empty-state success message when loading actually failed.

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
unused helpers/imports. Old docs duplicate backlogs and claim conflicting
readiness; backend README still advertises 179 tests.
Fix: preserve history behind clear supersession links; maintain one live register
and generated inventory. Remove proven-unused imports/dead UI, then extract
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

Status: confirmed. `core/security.py` uses Passlib's Argon2 backend, but
requirements only requests `passlib[bcrypt]`. The local environment happens
to contain argon2-cffi 25.1.0. A clean install must not rely on that incidental
package. Fix: explicitly pin argon2-cffi and request Passlib's Argon2 extra.
Acceptance: clean dependency installation supports hashing/verifying a password,
legacy bcrypt verification still works, and dependency audit includes Argon2.

## Implementation order and compatibility

1. Restore deterministic validation (Q01/Q02) and document current truth (Q04).
2. Fix tenant access, output encoding, PDF trust boundaries, fake security UI,
   verification freshness, bootstrap and token validation (Q05–Q08/Q10/Q13/Q16/Q28).
3. Fix bounded parsing and broken frontend flows (Q26/Q27/Q29–Q32).
4. Implement versioned trust/key/data and atomic billing designs with migration
   rehearsals (Q09/Q11/Q12/Q14/Q17–Q25).
5. Complete operations, performance, accessibility and the endpoint matrix.

Small source repairs in this pass should require no production schema migration.
Larger findings above explicitly require migration/reissue/operator decisions.
Rollback a source repair by reverting its diff; never restore old access bypasses
to resolve a legacy-data failure. Recover/review the affected data instead.

## Implementation log

- 2026-09-15: created this register before any source repair; started evidence reconciliation.
- 2026-09-15: added repair regressions before implementation: 16 failed / 6 passed,
  reproducing invoice access/HTML, PDF bypass, missing token claims and cache bypass.
- 2026-09-15: Q01/Q03/Q05–Q08 source repairs implemented; verification in progress.

## Remaining audit work

The coverage table is a worklist, not a completion claim. Additional findings
will be appended with concrete source evidence and verification requirements.
