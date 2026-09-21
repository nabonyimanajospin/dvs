# DDVS production readiness review — 21 September 2026

Baseline: `4f2f474`; clean worktree at review start. Review requested after subsequent
repairs. This report supersedes previous readiness conclusions, not their history.
It is written incrementally: a saved section is available even if the session ends.
Scope: repository review and available local checks; no live hosting credentials,
production dataset, penetration test, or load-test result has been supplied.

## How to read the scores

Each aspect has five named acceptance gates. I = implemented in inspected source
(1 point), P = partially implemented (.5), O = missing/defective (0), U = unverified
(0). Percentage = points / 5 × 100. These are **checklist completion estimates**,
not a probability of security, test coverage, or production reliability. Source
inspection and executed tests are reported separately. A release blocker overrides
any percentage; an average score is not permission to deploy.

Severity: P1 = resolve before public production; P2 = important follow-up.
Effort: S = localized change; M = coordinated change/tests; L = schema or architecture.
Every finding below specifies files, intended behavior, and acceptance evidence.
This review documents recommendations; it does not change application behavior.

## Decision and scorecard

**Not ready for public production approval.** Confirmed wiring/configuration
defects and unexecuted release tests remain. This is a broad source assessment,
not a complete penetration test or execution of every endpoint and screen.
Unverified gates reduce the scores; they do not mean the feature is absent.

| Aspect | Checklist completion | Main remaining gate |
|---|---:|---|
| Authentication | 60% | MFA and reset transaction/delivery |
| Authorization | 70% | Stable holder identity and full isolation tests |
| Sessions | 50% | Access-token logout and portal coexistence |
| Security hardening | 30% | Security Redis and PDF isolation |
| Credential integrity | 50% | Version 2 public verification wiring |
| Billing | 40% | Entitlement/payment concurrency proof |
| Data | 40% | Mandatory schema agreement and transaction tests |
| API connections | 40% | Execute success/denial tests for all 115 operations |
| Performance | 30% | Bounded workloads and measured load results |
| UI/UX | 20% | Real browser journeys and accessibility review |
| Code quality | 40% | Reproducible install/build/test gates |
| Operations/docs | 20% | Actual restore/key recovery evidence |

GitHub check: read-only `git ls-remote origin refs/heads/main` returned
`4f2f47429affdf5fabc77eeee2a89eb8ea947844`, identical to local HEAD.
**Application commit matches GitHub main.** This review's documentation changes
are local and uncommitted; GitHub Actions results were not fetched or certified.

## 1. Authentication — 60% (source checklist)

Gates: modern password hashing I; token type/lifetime validation P; login abuse
controls I; password-reset lifecycle P; privileged MFA O.

### Already implemented

- `dvs-backend/app/core/security.py`: Argon2 for new passwords, legacy bcrypt,
  explicit HS256, required exp/iat/sub, token categories, generated access jti.
- `app/services/refresh_session_service.py`: registered refresh families, locked
  rotation, replay revocation. This must still be exercised on PostgreSQL.
- `app/services/password_reset_service.py`: hashed random reset tokens,
  expiry, row lock on consumption and password-change timestamp.

### R01 — P1 / M — Administrative MFA remains unavailable

Evidence: `dvs-frontend/components/admin/AdminSecurityTab.tsx` explicitly states
MFA is unavailable; password login in `app/api/v1/endpoints/auth.py` has no second
factor challenge. Removing the previous fake controls was correct, but did not
implement MFA. For a service issuing trusted credentials, privileged account
takeover remains a significant release risk.

Implementation: add a server-owned MFA enrollment/challenge/recovery service,
models and additive Alembic migration. Issue full staff cookies only after the
second factor; use a short-lived restricted challenge before it. Store encrypted
TOTP secrets or WebAuthn credentials, hash single-use recovery codes, rate-limit
challenges, require recent authentication for changes, and audit recovery. Wire
`auth.py`, `schemas/auth.py`, both staff login screens and the security panel.
Do not generate recovery codes exclusively in the browser.
Acceptance: password alone cannot obtain admin privileges; expired/replayed
challenge and reused recovery code fail; enrollment and recovery work after restart.

### R02 — P2 / S — Normalize malformed JWT claims to authentication failures

Evidence: `decode_session_token` invokes python-jose before its own numeric checks;
the access dependencies catch JWTError only. Inspect/test null, list, infinite and
oversized numeric exp/iat values for library TypeError/OverflowError, instead of
assuming all decoder failures are JWTError.
Implementation: in `core/security.py`, catch only expected claim parsing failures
and rethrow JWTError; apply explicit jti validation where revocation depends on it.
Keep strict type/category checks. Add HTTP-level tests to `tests/test_auth_flows.py`
and `tests/test_student_portal.py`; invalid credentials must return 401, never 500.

### R03 — P1 / M — Reset delivery and transaction completion need proof

Evidence: `password_reset_service.py` commits the token before mail and swallows
delivery exceptions. Completion calls a helper that commits the password/reset
before appending the audit event. A delivery failure is invisible; an audit failure
can leave a successful security change with an error response.
Implementation: make token consumption/password change/refresh revocation/audit
one transaction, moving commits to the owning service. Enqueue delivery through
a transactional outbox, keep non-enumerating public responses and expose delivery
failure to operators. Lock the user as well as the reset record where different
outstanding tokens can race. Acceptance: concurrent reset, SMTP outage, DB rollback
and audit failure tests on PostgreSQL; no raw reset tokens in logs.

## 2. Authorization and tenant isolation — 70% (source checklist)

Gates: role dependencies I; staff tenant filters I; artifact access gate I;
stable holder ownership P; complete executed endpoint permission matrix U.

Confirmed improvements: `api/deps.py` checks active users and institution state;
`api/v1/endpoints/payment_admin.py` scopes institution invoices;
`services/artifact_access.py` checks ownership, document/institution state and
stored PDF integrity before delivery. These controls still require negative tests.

### R04 — P1 / M — Prove isolation for every operation

Files: `api/v1/router.py`, all `api/v1/endpoints/*.py`,
`tests/test_route_authorization_matrix.py`, PostgreSQL integration tests.
Generate the current method/path inventory. For every protected operation test
anonymous, wrong role, inactive account, suspended institution, another tenant's
resource identifier, and authorized access. Include nested IDs, downloads, exports,
search, metrics and billing. A dependency existing on a route is insufficient
evidence that its query is tenant scoped. Record untested routes explicitly.

### R05 — P1 / L — Define stable holder identity and reassignment rules

Files: `api/deps.py`, `api/v1/endpoints/student_portal.py`, Student/Document models,
`services/artifact_access.py`. Holder identity and document access currently rely
on email comparisons, including direct document email OR linked student email.
Specify what happens when a student email changes or an address is reassigned.
Introduce an immutable holder account ID and explicit verified document grants;
migrate existing associations with review of ambiguous cases. Reverify changed
addresses and revoke affected sessions/grants. Test old/new address ownership,
cross-institution duplicate addresses and conflicting student/document addresses.

## 3. Session management — 50% (source checklist)

Gates: secure cookie settings I; registered refresh rotation I; immediate staff
logout invalidation O; holder session lifecycle P; concurrent portal coexistence O.

### R06 — P1 / M — Staff logout leaves access tokens usable

Files: `api/v1/endpoints/auth.py`, `api/deps.py`,
`services/refresh_session_service.py`, `core/security.py`.
Logout revokes refresh sessions and clears browser cookies, but staff authentication
does not check access-token revocation. A copied access token remains valid until
expiration (default 30 minutes). Bind access tokens to a persisted session/family
and check revocation, or implement a shared access-token denylist with expiry.
Define current-session versus all-session logout explicitly. Acceptance: replay
the exact pre-logout access token against a protected route and obtain 401;
verify across workers and after restart, including refresh/logout races.

### R07 — P2 / M — Holder sessions and CSRF cookies need lifecycle fixes

Files: `core/cookies.py`, `middleware/csrf.py`, `api/deps.py`,
`api/v1/endpoints/student_portal.py`, frontend `lib/api.ts` and `middleware.ts`.
Holder access cookies last 30 days; revocation is checked only when jti is present.
Require a valid jti/session reference, use short-lived access plus registered
refresh sessions, and expire denylist records safely. Staff and holder portals
share one csrf_token cookie: logging out of one removes the other's CSRF token.
Use separate portal CSRF names and matching client/header handling. Test both
portals signed in together, logout of either, other portal mutation, and expiry.
Also support safe refresh when staff access expires during full-page navigation:
the frontend middleware currently redirects before the client can refresh.

## 4. Security hardening — 30% (source checklist)

Gates: bounded upload bytes I; isolated PDF parsing O; shared fail-closed abuse
controls P; production secret/deployment validation U; current vulnerability scan U.

### R08 — P1 / M — Security limiter storage is not consistently wired

Files: `core/config.py`, `services/login_limiter_redis.py`,
`services/rate_limit_redis.py`, OTP Redis service, `docker-compose.prod.yml`.
REDIS_SECURITY_STATE_URL exists but inspected consumers still use REDIS_URL.
Login/general limiters fall back to process-local memory on Redis failure, which
does not enforce a deployment-wide limit. Wire a dedicated shared security store;
configure no-eviction behavior and explicit failure handling for authentication
and costly public verification. Test multi-worker limits, Redis loss/restart and
memory exhaustion; demonstrate the public response and alert for each failure.

### R09 — P1 / M — PDF byte limits do not bound parser resource usage

Files: `services/upload_validation.py`, document/bulk import and public upload
verification callers. The inspected validator runs pypdf inside the request
process. A 20 MB/500-page cap does not bound decompression, CPU or memory.
Move parsing/rendering into a restricted worker process with hard time/memory
limits and no network; constrain queue size and concurrency. Validate every PDF
entry point through it. Test real malformed/compressed PDFs, timeout, worker kill
and continued API health. Unit fixtures that mock validators cannot prove this.

## Execution evidence — saved immediately

Backend unit command at this baseline: `.venv/Scripts/python.exe -m pytest
dvs-backend/tests -q --tb=short` with isolated test service settings.
**Stopped at collection: 26 errors, missing psutil.** The dependency is declared
by a recent commit but absent from this local virtual environment. No passing
suite can be claimed. Recreate/install the declared test environment, rerun and
record results. Unit conftest mocks PostgreSQL and PDF validation; separately run
real PostgreSQL integration and real PDF security tests before release.

Frontend `npm.cmd run lint`: **PASS**, exit 0.
Frontend `npm.cmd run build`: compilation succeeded, then **FAILED type checking**:
missing `@playwright/test` and resulting implicit-any fixture errors in
`e2e/core-user-flows.spec.ts` / `playwright.config.ts`.
The package is declared but not installed locally. Do not remove these tests or
exclude them just to get green; run clean dependency installation and rerun.
The build also reports the deprecated Next middleware convention. Track its
migration separately from the release-blocking install/type-check failure.
Generated next-env.d.ts changes were reverted to preserve documentation-only scope.

## 5. Credential integrity and verification — 50% (source checklist)

Gates: snapshot signing I; public verifier integration O; issuer state gate I;
artifact integrity P; rotation/migration end-to-end proof U.

### R10 — P1 / M — Version 2 signing is not wired into public verification

Evidence: `services/document_service.py` creates snapshot_version=2 and passes
credential_snapshot to sign_document_for_institution. In
`services/verification_service.py`, BOTH verify_signature_for_institution calls
omit credential_snapshot and snapshot_version. In `services/signing.py`, those
arguments determine whether verification checks the snapshot or legacy payload.
Thus newly signed v2 documents take the wrong verification path. This is a
release blocker even if isolated signing unit tests pass.
Implementation: dispatch explicitly by the persisted supported signature version,
pass the exact immutable snapshot and applicable historical key, reject missing,
corrupt or unsupported v2 data, and prohibit fallback to legacy payload for v2.
Only render certified fields from the successfully verified snapshot. Bind the
served PDF hash to that same signed payload; a matching mutable database hash
alone is not cryptographic proof. Acceptance: issue and approve real credentials
through the API, then verify and download them; repeat after key rotation. Mutate
each certified field, snapshot, PDF and stored hash independently and expect
failure. Include real legacy fixtures and explicitly document supported versions.

## 6. Billing and entitlement — 40% (source checklist)

Gates: institution invoice isolation I; webhook failure retry behavior I;
single entitlement policy U; concurrent quota correctness U;
provider reconciliation/end-to-end proof U.

### R11 — P1 / M — Reconcile billing policy and prove payment fulfillment

Files: `services/billing_service.py`, `services/payment_service.py`,
`core/billing_config.py`, document issuance services, billing endpoints and
frontend `lib/services/billing.ts` / `components/billing/`.
The billing service returns early for charges-disabled and complimentary accounts,
while its display text describes a 150-document/90-day trial. Monthly usage checks
count rows before issuance; this alone cannot enforce a concurrent hard limit.
Trace all issuance paths and consolidate effective trial, plan, user and document
limits into one policy. Reserve quota atomically with issuance; rollback on failure.
Do not replace any existing atomic counter without checking its transaction scope.
The webhook now correctly returns 500 on unexpected fulfillment failure. Still
prove signed-event validation, duplicate delivery, wrong amount/currency, delayed
events, concurrent delivery, refund/cancellation and transaction rollback against
the real database. Store provider-event uniqueness and fulfill in one transaction.
Reconcile provider state with local records through a documented operator process.
Acceptance: API and UI show the same limits/prices/status for each billing mode;
parallel last-slot requests issue at most one credential; duplicate payments do
not extend entitlement twice. Keep paid launch gated on these results.

## 7. Data structure and transactions — 40% (source checklist)

Gates: student identity uniqueness I; document tenant composite FK I;
migration/model agreement U; failure atomicity U; concurrent integration proof U.

`models/student.py` defines institution/student-number uniqueness and
`models/document.py` defines a composite foreign key and useful query indexes.
These are meaningful improvements, conditional on successful production migration.

### R12 — P1 / M — CI explicitly ignores schema drift

File: `.github/workflows/ci.yml`, step “Verify migration and model agreement”.
`alembic check || true` reports success even when the model and migrated schema
disagree. Remove the suppression after resolving actual differences. Test empty
database upgrade and upgrade of a representative old schema, run alembic check,
and verify constraints with deliberately invalid tenant references. Record a
backup/recovery strategy before data-changing migrations. Review internal commits
in reset, billing and document services so an outer operation can roll back all
database changes together; handle uploaded-object cleanup through durable jobs.

## 8. API coverage and connections — 40% (source checklist)

Gates: current route inventory I; central access dependencies I;
all operation success tests U; all operation denial tests U;
real external-service failure tests U.

Regenerated [ENDPOINT-INVENTORY.md](ENDPOINT-INVENTORY.md): **115 API operations**,
plus health/static routes. This is source wiring evidence, not 115 working endpoints.
R04 is the release gate. Extend the inventory with success-test, permission-test,
dependency-failure-test and result columns. Inspect router-level dependencies and
handler-internal checks as well as the listed signature dependencies. Execute
against PostgreSQL, Redis, object storage and a test mail transport. Use provider
test mode for payments; never exercise real charges in this audit.

## 9. Performance and responsiveness — 30% (source checklist)

Gates: relevant document indexes I; bounded listing/query shapes P;
expensive-work isolation O; representative load results U;
latency/error-budget monitoring proof U.

### R13 — P2 / M — Bound holder lists and verification background work

Files: `api/v1/endpoints/student_portal.py`, `services/verification_service.py`,
`scripts/load_test.py`, holder document UI/service callers.
The holder documents query loads all results; add stable cursor pagination and
bounded limits with matching client pagination. Public verification starts daemon
threads for notifications; use a bounded durable queue with deduplication/retries
instead of unbounded per-request work that can disappear on restart. Preserve
fresh issuer/revocation checks when optimizing verification. Measure database
queries, object reads, memory and p50/p95/p99 latency for expected tenant sizes,
bulk issuance and parallel public verification. Agree load/latency targets and
publish the actual dataset, concurrency and results; no speed claim is established.

## 10. UI/UX, accessibility and user flows — 20% (source checklist)

Gates: frontend lint I; complete browser journeys U; keyboard/accessibility U;
mobile overflow/interaction U; loading/error/recovery behavior U.

### R14 — P1 / M — Browser tests do not prove the named journeys

Files: `dvs-frontend/e2e/core-user-flows.spec.ts`, `playwright.config.ts`,
`package.json`, `.github/workflows/ci.yml` and screens identified by failures.
The verifier test conditionally skips interacting with missing controls and does
not assert a verdict. Login submits without asserting the error; the mobile test
only asserts body visibility. CI does not run Playwright. Replace these with
mandatory assertions and seeded backend fixtures: staff login/refresh/logout,
holder OTP and document access, issuance/approval/verification/revocation, billing
and tenant-denial flows. Run against production build with controlled API/mail,
and collect traces. Assert correct routes, loading/error/empty states, keyboard
focus and modal dismissal, accessible names, contrast and no horizontal overflow
at phone/tablet/desktop widths. The current source scan cannot certify visual
quality or ease of use; an actual browser review remains required.

## 11. Code quality and reproducibility — 40% (source checklist)

Gates: frontend lint I; declared dependency versions I; clean build U;
backend suite U; reproducible CI installation O.

### R15 — P1 / S — Restore meaningful build/test gates

Files: `.github/workflows/ci.yml`, frontend `package.json`/`package-lock.json`,
backend `requirements.txt`, `tests/conftest.py` and `integration/`.
CI falls back from npm ci to npm install --legacy-peer-deps; this can hide a broken
lockfile or peer dependency conflict. Require npm ci to succeed and fix declared
versions/lockfile explicitly. Recreate the Python environment from requirements
and rerun backend tests (current local collection blocked by missing psutil).
Keep mocked unit tests separate from real database/PDF tests. Add the R10 API
regression before trusting passing signing unit tests. Remove dead code only after
reference/route searches and regression coverage; do not delete migration history
or legacy verification support merely because it appears old.

## 12. Operations, keys and documentation — 20% (source checklist)

Gates: deployment configuration exists I; security-store configuration O;
restore evidence U; key recovery/rotation evidence U; documentation consistency O.

### R16 — P1 / M — Production configuration contradicts recovery claims

Files: `docker-compose.prod.yml`, `docs/BACKUP-RESTORE-DRILL.md`,
`infra/backup/`, `core/kms.py`, `core/config.py`, deployment runbooks.
The drill document claims Redis noeviction and AOF, but the production compose
explicitly uses allkeys-lru and does not enable AOF. Resolve the configuration
and repeat the drill using the actual deployment. Existing PASS statements are
historical assertions, not independently reproduced evidence in this review.
Capture sanitized commands, versions, logs, artifact hashes and restore timings.
Restore DB, object storage, signing keys and audit HMAC keys together; verify old
credentials after recovery. Define RPO/RTO, alert ownership, TLS renewal, rollback,
mail failure handling and incident response. Pin deployable image versions/digests
(MinIO currently uses latest). Test fresh production startup and readiness checks.

### R17 — P1 / M — Key-provider abstraction needs an explicit operational contract

`core/kms.py` uses local AES-GCM encryption with a configured master secret; the
factory always constructs EnvelopeKMSProvider. This is not evidence of a managed
KMS/HSM connection. Validate the selected provider and required strong secrets at
startup, reject unsupported providers, document master-key custody/versioning and
restore, and test rewrapping/rotation without loss. Remove emergency hardcoded
fallback behavior. In `services/signing.py`, distinguish compromised from retired
keys and define the trust result for each; a mathematical signature match must
not silently imply that a compromised issuer key is trusted. Test historical
verification and key compromise in the public endpoint, not just helper functions.

### R18 — P1 / S — Metrics expose internal aggregates without authentication

Files: `api/v1/endpoints/metrics.py`, `api/v1/router.py`,
`infra/nginx/nginx.conf`, `tests/test_metrics_endpoint.py`.
Both /api/v1/metrics forms only depend on get_db; the router adds no auth guard.
They disclose process/pool information and system-wide document/verification totals,
and execute two table counts on each scrape. Move scraping to a private listener
or require a dedicated monitoring credential with network restriction; ordinary
tenant users must not receive global metrics. Cache/precompute expensive aggregate
values and bound scrape concurrency. Test anonymous/wrong-credential denial at
both direct API and public proxy, authorized scraping, and large-table overhead.

## Implementation order and completion contract

1. **Restore reliable evidence (R12/R15):** clean dependency environments, mandatory
   schema check, collect real backend/frontend results. Do not call environment
   installation failures application-code defects; do not hide failures.
2. **Repair trust and exposure (R10/R18):** regression tests first, versioned
   signature verification and private metrics. Prove through real API requests.
3. **Close identity/session controls (R01–R07):** ownership specification, MFA,
   logout, reset transactions, portal coexistence, full role/tenant matrix.
4. **Harden runtime and payments (R08/R09/R11/R13/R17):** security Redis, bounded
   parsing/queues, entitlement atomicity, provider reconciliation, key lifecycle.
5. **Release proof (R04/R12/R14/R16):** migrated PostgreSQL integration, all
   endpoint cases, production-build browser journeys, accessibility/load results,
   deployment smoke tests, dependency audit and independently repeatable restore.

All R01–R18 are **OPEN** recommendations or verification gates, not applied fixes.
For each change, first update this report/tracker to IN PROGRESS; record exact files,
test command/result and remaining limitations; mark VERIFIED only after acceptance
evidence exists. If a hypothesis is disproved, retain its ID and record the evidence
as NOT REPRODUCED instead of implementing speculative code. R02 and unexecuted
concurrency scenarios specifically require reproduction before prescribing a fix.
Some product-level policies (holder reassignment, compromised keys, trial limits)
require explicit documented decisions before schema migration or behavior changes.

## Further evidence still required

No current dependency vulnerability scan, real browser session, live payment test,
production load run, fresh PostgreSQL migration rehearsal or recovery drill was
executed in this pass. Privacy retention/deletion rules, audit HMAC chain behavior,
email deliverability, CSP/CORS/proxy settings and deployment secret custody need
targeted follow-up validation. Do not infer absence of defects from this report.
Retain old audits as historical context; their VERIFIED/PASS labels are not new
evidence at this baseline. No source fixes, dependency installs, deployments,
commits or pushes were performed in this review.

## Implementation references

- Server-side logout invalidation: [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- Signed webhook verification, duplicate events and delivery ordering:
  [Stripe webhook documentation](https://docs.stripe.com/webhooks).

## Review progress

Twelve aspect sections saved incrementally; 18 findings/gates documented; endpoint
inventory regenerated; local/GitHub commit comparison completed; available lint,
build and backend test attempts recorded. Production approval remains blocked.
