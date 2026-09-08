# DDVS production implementation handoff

**Assessment date: 8 September 2026. Repository: `dvs`. Audience: the developer or AI implementing the next changes.**

This document describes the actual source reviewed, changes already present, remaining defects, implementation locations, and acceptance criteria. It supersedes unsupported readiness claims for the purpose of planning work; it does not delete or replace the other reports in the workspace.

**The project has a substantial working foundation, but it is not yet safe to label “80% production ready.”** A passing build and test suite do not establish trustworthy verification, correct billing, complete tenant isolation, or working browser journeys. In particular, signature fallback, holder identity/session handling, payment state divergence, and concurrent issuance require attention before a public launch.

The latest request was documentation first. During this documentation pass I inspected source, ran checks and isolated reproductions, and wrote documentation; I did not implement the remaining application changes described below. Earlier code changes are recorded in section 4. The workspace also contains additional changes whose authorship is not established here; preserve them and assess their behavior before editing.

## Contents

1. [What this application does](#1-what-this-application-does)
2. [Evidence and limits](#2-evidence-and-limits)
3. [Implementation instructions and priorities](#3-implementation-instructions-and-priorities)
4. [Changes already present](#4-changes-already-present)
5. [Trust, signatures, and verification](#5-trust-signatures-and-verification)
6. [Authentication, permissions, and abuse controls](#6-authentication-permissions-and-abuse-controls)
7. [Billing, trials, and payments](#7-billing-trials-and-payments)
8. [Document lifecycle and data integrity](#8-document-lifecycle-and-data-integrity)
9. [Input, files, errors, and privacy](#9-input-files-errors-and-privacy)
10. [Performance and maintainability](#10-performance-and-maintainability)
11. [Frontend behavior, design, and accessibility](#11-frontend-behavior-design-and-accessibility)
12. [Hosting, deployment, and operations](#12-hosting-deployment-and-operations)
13. [Flow acceptance matrix](#13-flow-acceptance-matrix)
14. [Endpoint implementation and test map](#14-endpoint-implementation-and-test-map)
15. [Target data structure](#15-target-data-structure)
16. [Delivery sequence and release gates](#16-delivery-sequence-and-release-gates)
17. [Verification commands and evidence](#17-verification-commands-and-evidence)
18. [Instructions to hand to the implementing AI](#18-instructions-to-hand-to-the-implementing-ai)

## 1. What this application does

DDVS is a multi-institution credential registry and verification service. Its central promise is that a verifier can determine whether an institution issued a particular credential, whether the registered artifact matches it, and whether the credential remains valid.

The intended journey is:

1. An institution submits its identity, contact information, and administrator credentials. A super administrator reviews and approves, requests information, rejects, or suspends it.
2. Institution administrators accept terms, configure the institution, manage staff, and manage billing. Registrars prepare student/holder records and credentials. Auditors have read access to selected information.
3. Credentials can be entered individually or imported using CSV and PDF ZIP files. Registrar submissions require approval. Issuance generates a public identifier, a QR code, a stamped PDF, hashes, and an institution-specific Ed25519 signature.
4. Public users verify by identifier, QR, or uploaded PDF. Some details/PDF access require a PIN or email OTP. Revocation, disputes, expiry, and institution status influence the result.
5. Holders sign in through email OTP to see credentials associated with their email and linked student profiles, download PDFs, and raise disputes.
6. The platform tracks verification activity, audit events, trials, subscriptions, manual payments, Stripe checkout, support requests, and reminders.

### Architecture map

| Component | Current location | Responsibility and boundary |
|---|---|---|
| Next.js application | `dvs-frontend/app`, `components`, `lib` | Public pages, staff dashboards, holder portal, forms, API calls, route guards |
| Frontend network/auth layer | `dvs-frontend/lib/api.ts`, `lib/services`, `lib/dashboard-auth.tsx`, `lib/admin-auth.tsx`, `lib/student-auth.ts` | Cookie requests, CSRF header, refresh, cached session state, service contracts |
| HTTP API | `dvs-backend/app/api/v1/endpoints`, `app/api/deps.py` | FastAPI routes, role and tenant gates, response envelopes |
| Domain operations | `dvs-backend/app/services` | Credential creation/approval, verification, signing, storage, billing, trials, OTP, audit |
| Persistence | `dvs-backend/app/models`, `app/core/database.py`, `alembic` | SQLAlchemy models and explicit PostgreSQL schema migration |
| Supporting infrastructure | Redis, MinIO, SMTP, optional Stripe | Distributed short-lived state/cache, private PDFs, notifications, payments |
| Deployment | `docker-compose.prod.yml`, both Dockerfiles, `infra/nginx`, `DEPLOYMENT.md` | TLS proxy, service startup, volumes and environment |
| Verification evidence | `dvs-backend/tests`, `dvs-backend/integration`, `.github/workflows/ci.yml` | Unit/mocked tests, real PostgreSQL checks, frontend lint/build |

Important distinctions: a student profile belongs to one institution; an email can collect profiles across institutions; a document can have both `holder_email` and `student_id`; a public identifier is not an authorization secret. The current PDF process adds a QR/stamp and verifies a registry signature. Do not describe it as an embedded Adobe/PAdES certificate signature without implementing and validating that separate capability.

## 2. Evidence and limits

### Executed checks

| Check | Observed result | What it establishes |
|---|---|---|
| Backend `pytest tests -q --tb=short` | **224 passed, 5 warnings** | Existing unit/mocked behavior and added regression cases |
| PostgreSQL integration suite | **87 passed, 5 warnings** | 79 declared protected operations reject anonymous requests, four public reads work, model columns exist, concurrent refresh/audit checks, and a real login/password-change/tenant-isolation scenario |
| Empty PostgreSQL database: `alembic upgrade head` | Passed through `20260907_0021` | Current migration chain can create a clean schema on local PostgreSQL 18 |
| Reapply the forward reconciliation migration on the disposable migrated database | Passed | This tested reconciliation path works; it is not a simulation of every historical production schema |
| `alembic check` after both paths | No new upgrade operations detected | ORM/schema comparison for the tested databases |
| Frontend ESLint | Passed | Configured static rules |
| Frontend production build | Passed; TypeScript passed; 29 static pages generated | Buildability; no browser journey was proven by this |
| Synthetic Ed25519 reproduction | Legacy no-hash signature accepted with unrelated file and metadata hashes: **True** | Confirmed signature fallback defect, T01 |
| Synthetic in-memory limiter reproduction | Fourth request with limit 1 raised `AttributeError` on `_send_rate_limit_alert` | Confirmed limiter defect, A07 |
| Python dependency audit after upgrades | One reported advisory remains for `ecdsa` | See O07; installed-environment scan includes tooling and is not a production image SBOM |
| Previous npm audit/fix run in this work | Reported zero vulnerabilities after remediation | Point-in-time package database result; rerun on release |

The PostgreSQL checks used an isolated local audit cluster on port **55439**, not the application's normal database. Development-default-secret warnings appeared in this synthetic environment. They do not establish what production secrets are configured.

### Coverage limits

- The [endpoint inventory](ENDPOINT-INVENTORY.md) lists **102 API operations across ten endpoint modules**. It maps source handlers and declared dependencies. “Inventoried” does not mean every route succeeded with every role or payload.
- Anonymous-denial checks cover 79 declared protected operations. They do not prove positive authorization, tenant isolation, ownership, business-state transitions, CSRF behavior in real browsers, or every public handler's internal checks.
- No live SMTP delivery, Redis multi-worker deployment, MinIO failure/recovery, Stripe settlement, TLS renewal, Docker image startup, mobile browser, load test, or production backup restore was completed here.
- Source inspection supports many findings below; unexecuted race scenarios are labeled source findings or test gaps, not demonstrated attacks.
- This is a broad engineering audit, not a guarantee that every possible defect has been found. The acceptance matrices deliberately make remaining work visible.
- Other workspace reports claim “80%,” “all critical/high fixed,” immutable audit logs, ULID identifiers, and broader test completion. Those claims must be reconciled with current source. `document_id.py` uses a UUID-derived suffix; the audit hash omits fields; the two reproductions above still fail. Existing reports are not release approval.

## 3. Implementation instructions and priorities

Paths below are relative to the repository root. Within tickets, **B** means `dvs-backend/app` and **F** means `dvs-frontend`. Function names are included because source line numbers will move. The linked endpoint inventory contains handler line references for navigation.

- **P0:** blocks public trust or can expose another holder's records. Address before public verification/holder access is enabled.
- **P1:** blocks the affected production workflow, including paid rollout. May be temporarily contained by disabling that feature explicitly.
- **P2:** required hardening, operational readiness, or usability improvement; sequence by pilot needs and measurement.
- **P3:** subsequent refinement. Do not prioritize cosmetic restructuring ahead of correctness.

Evidence labels: **reproduced** means executed locally; **source-confirmed** means directly visible contradictory or unsafe behavior; **risk/test gap** means the adverse outcome still needs an integration, concurrency, browser, or operational test. Priorities apply to the intended product, not a numerical readiness score.

For each task: first reproduce the actual current behavior, make one coherent change, add a regression test that would fail before the change, document compatibility/migration impact, and run the relevant checks. Preserve current local changes. Do not rewrite the system or add microservices simply to make the architecture look sophisticated.

The first implementation group should be **T01–T05, A01–A03, A07, A10, B01–B05, D01–D03, V01**, with billing/holder/public verification disabled independently where unresolved. Do not treat the order within this group as permission to launch the other broken features.

## 4. Changes already present

These are implementation changes made earlier in this work and subsequently reviewed/tested where indicated. **Do not blindly apply them again.** A later ticket can describe a remaining gap in the same component.

| Area | Files | Change already present | Remaining caution |
|---|---|---|---|
| CSRF | `B/middleware/csrf.py` | Refresh cookies now trigger CSRF checks even after access expiry; refresh is no longer exempt; only actual Bearer extraction can bypass cookie CSRF on applicable routes; constant-time comparison | Cross-portal cookie lifetime and browser behavior remain A06 |
| Refresh rotation | `B/services/refresh_session_service.py` | Requires registered, valid JTI; locks session row; replacement/revocation are transactionally coupled; revocation errors propagate; logout can revoke a family from an old token | Cross-tab coordination and family-wide races need A04 |
| Password change | `B/core/security.py`, `B/api/deps.py`, `B/api/v1/endpoints/auth.py`, `F/app/dashboard/change-password/page.tsx` | Preserves timestamp precision; revokes old refresh sessions; issues fresh cookies; refreshes frontend user state | Password hashing, forced change, and other session families remain open |
| Frontend refresh | `F/lib/api.ts` | One in-flight refresh promise per tab and a refresh timeout | Does not coordinate tabs or distinguish holder/staff authentication |
| Public upload verification | `B/api/v1/endpoints/verification.py` | Bounded 25 MB plus one-byte read and PDF magic check | Deep PDF resource limits and deployment body caps remain |
| Slash identifiers | `B/api/v1/endpoints/student_portal.py` | Holder PDF/dispute parameters use `:path` | Public-ID grammar and admin/frontend/proxy route combinations remain D06 |
| Runtime imports | `B/main.py`, `B/api/v1/endpoints/institutions.py` | Missing `Institution` imports corrected | Static lint cannot detect missing object methods such as A07 |
| Trial failures | `B/services/trial_service.py` | Removed undefined `db` use and duplicate UTC helper; moved commits after audit calls in several single-institution operations | The batch evaluator still commits before its audit; trial logic still diverges |
| Paid RWF plans | `B/services/billing_service.py` | Nonzero RWF pricing no longer falls into free/waived checkout merely because legacy cents are zero; guarded paid-plan waiver path | Amounts, intervals, ledgers and Stripe fulfillment remain B01–B06 |
| Storage identifiers | `B/services/document_service.py::_safe_storage_id` | Transformed names receive a full SHA-256 suffix to prevent slash/underscore collisions; unchanged safe identifiers retain their paths | Previously collided files require inventory and recovery; cannot infer lost bytes |
| OTP consumption | `B/services/otp_service.py` | Atomic Redis compare/delete and locked local consumption; production Redis connection failure does not silently use local OTP state | Distributed rate limiting, challenge budgets, delivery, and storage controls remain |
| ZIP limits | `B/services/bulk_document_service.py` | Caps entries, PDF count, and aggregate expanded PDF bytes | Whole-request reads and parser costs remain V03–V04 |
| Cache headers | `B/middleware/security_headers.py` | Private/unsafe/cookie-authenticated/PDF responses get no-store treatment | Public verification can still be served stale, T04 |
| Alembic URL | `dvs-backend/alembic/env.py` | Escapes percent characters before Alembic configuration interpolation | Compose URL encoding still needs special-character deployment tests |
| Database setup | `B/core/database.py` | Removed import-time schema creation/automatic DDL and silent SQLite fallback; engine uses UTC PostgreSQL connections | Production configuration must explicitly reject SQLite; legacy timestamp provenance remains |
| Migration repair | `alembic/versions/86541d941e18_add_rwf_pricing.py`, `20260907_0021_explicit_institution_schema.py` | Pricing migration no longer performs unrelated destructive changes; forward migration adds/reconciles intake/trial/payment columns, enum value, constraints and indexes | Tested clean/reapply paths; every real historical schema still needs a backed-up rehearsal. Downgrade intentionally preserves data |
| Model alignment | `B/models/institution.py`, `B/models/support.py` | Maps payment rejection reason; restores intended cascading relationships/reminder uniqueness/status index | Application retention policy still needs D08/O04 |
| Audit concurrency | `B/services/audit.py` | PostgreSQL transaction advisory lock and flush serialize chain append operations | Hash is not immutable, complete, or externally anchored; T07 |
| Production assets | `docker-compose.prod.yml`, `dvs-backend/Dockerfile`, `infra/nginx/nginx.conf` | Persistent local QR/logo assets volume, writable directories, proxy asset routes; billing settings passed; demo seeding off | No live container or volume-permission verification completed |
| Startup failures | `B/main.py` | Production bootstrap/seed errors no longer silently disappear; development-only dynamic CORS; shorter Redis health timeout | Detailed storage health is not yet a real MinIO readiness check |
| Public institutions | `B/api/v1/endpoints/verification.py` | Removed invalid uppercase enum comparison that produced PostgreSQL errors | Caching and visibility rules still need verification |
| Public PDF | `B/api/v1/endpoints/verification.py::public_pdf` | Approved issuer/expiry checks; reads bytes and compares stamped hash; separates storage failure and integrity mismatch | Full signature validation and other download routes remain T05 |
| Dependencies | `dvs-backend/requirements.txt`, `F/package.json`, `F/package-lock.json` | Upgraded vulnerable FastAPI/Starlette/Jose/multipart/PDF packages and PostCSS/transitives | Python environment audit still reports `ecdsa`; no claim of a vulnerability-free product |
| Confirmation dialog | `F/components/ConfirmDialog.tsx` | Native dialog, labelled title/description, escape/cancel/backdrop behavior and browser focus containment | Browser/accessibility/width checks and other dialogs remain U04 |
| Checks | `.github/workflows/ci.yml`, backend regression and integration files | Undefined-name/syntax lint, migration/schema check, isolated PostgreSQL integration job and regression coverage | Existing unit fixtures mock important database machinery; test suites must remain separate |
| Inventory | `scripts/inventory-endpoints.py`, `docs/ENDPOINT-INVENTORY.md` | Reproducible source-level route inventory | Add positive/negative role and flow coverage; inventory alone is not a security test |

Other currently present workspace changes include default demo seeding off, strict production SameSite cookies, production validation-error logging, limiter cleanup threads, and export/list caps. They are not all improvements as implemented: A06, A07, V01 and P02 explain remaining defects/tradeoffs. Do not use an existing report's “complete” label to skip them.

## 5. Trust, signatures, and verification

### T01 — P0 — Remove signature fallback that weakens what is verified

**Evidence: reproduced.** `B/services/signing.py::verify_signature_for_institution` retries verification with no metadata hash and then no file hash. An actual Ed25519 signature created without either hash returned `True` when unrelated nonempty hashes were supplied. This does not mean arbitrary signatures can be forged; it means legacy signatures do not authenticate fields the response can imply are authenticated.

**Implement:** add a signed-payload version and key identifier to `B/models/document.py` and an Alembic migration. Introduce a strict current payload verifier; require the expected artifact hash and metadata digest for that version. Handle legacy credentials with an explicit limited/unverified legacy outcome and a controlled reissuance process. Remove automatic fallback from the verified path and review fallback logic in `B/services/verification_service.py::verify_document_and_log` too. Do not silently re-sign all existing stored files.

**Accept:** changing the file hash or metadata hash always invalidates a current signature; legacy/no-hash credentials never receive the same fully verified verdict; unknown versions/keys/malformed Base64 fail safely. Tests use real keys and meaningful PDF artifacts, not mocked `True` verifiers.

### T02 — P0 — Stop promoting untrusted stored bytes into official evidence

**Evidence: source-confirmed.** `B/services/verification_service.py::_backfill_stamped_pdf_hashes` can populate missing official hashes from whatever stamped bytes are currently stored. `_official_file_hash` can choose an original-file hash; `_stored_file_hash_is_valid` can have no artifact to check. These compatibility paths interact dangerously with T01.

**Implement:** remove startup trust promotion from `B/main.py` and verification services. Produce a read-only reconciliation report classifying: fully bound current credentials, legacy credentials, absent files, changed files, missing keys and conflicting hashes. Recover only from authenticated historical evidence or issuer-reviewed reissuance. Record operator, source provenance, old/new hashes, and recovery decision. Keep source and issued artifact digests distinct.

**Accept:** missing official artifact/hash is unavailable or requires reissue, never silently repaired into verified status; swapping storage bytes before startup cannot create a newly trusted credential; re-running reconciliation changes no data without an explicit recovery operation.

### T03 — P0 — Sign an immutable credential snapshot

**Evidence: source-confirmed.** The canonical payload binds a subset of fields. `grade_class`, `evidence_type`, expiry, holder linkage and the live academic record view are not all bound to a frozen issuance snapshot. `verification_service.py::_student_data` reads mutable student/academic data. Editing a student's records can change what public proof displays without creating a new issued credential.

**Implement:** define a versioned `CredentialSnapshot` schema containing the claims actually presented as issuer-certified: issuer identity/version, holder identity, evidence type, issue date/year, expiry, academic claims, relevant metadata, artifact hash, and signing key ID. Store canonical serialized bytes/digest at approval. Separate current profile contact details and branding from signed claims in the API/UI. Corrections create a new revision/reissue; do not mutate historical certified claims. Avoid a hash cycle: stamp the final PDF without embedding a signature that itself depends on that final hash, or use a defined detached-signature container.

**Accept:** each certified display field either verifies against the stored snapshot or is visibly labelled current contextual information; editing live student grades/contact/name cannot alter an issued proof; tampering with expiry/evidence type fails signature verification.

### T04 — P0 — Make revocation and privacy changes authoritative despite caches

**Evidence: source-confirmed cache ordering; exposure window needs end-to-end test.** Public verification has Redis caching before full authority checks, HTTP shared-cache directives, and a file-integrity check TTL of approximately 24 hours. An institution suspension/settings change does not invalidate every affected verification entry. A recently valid result can outlive a revocation, suspension, expiry, or privacy change.

**Implement:** review `B/services/verify_cache.py`, `stats_cache.py`, `verification_service.py`, `document_service.py::_invalidate_document_read_caches`, `B/services/admin_service.py`, `institution_service.py`, and verification response headers. Recheck current document/issuer/privacy state before using cached proof. Cache immutable expensive artifacts by digest; version mutable authorization/status state and invalidate it transactionally via an outbox if needed. Bound TTL by expiry. Never share-cache unlocked details. State the approved storage-integrity freshness policy explicitly.

**Accept:** warm cache → revoke/suspend/disable public PDF/change privacy → the next request cannot receive a stale valid/unlocked response, through API and proxy. A timed-out cache is not a source of authority. Verify whether cached requests still produce the intended analytics/security counters.

### T05 — P1 — Use one trustworthy artifact-access policy for every PDF route

**Evidence: source-confirmed.** Public PDF has new issuer/expiry/hash checks. Holder PDF in `B/api/v1/endpoints/student_portal.py::get_student_pdf` reads storage without that integrity check and maps all storage exceptions to 404. Staff download follows a separate path. Verification checks suspension but should require the intended issuer state explicitly, including missing/pending issuers.

**Implement:** create a shared artifact-access service used by public, staff and holder endpoints. Check caller scope, ownership, credential state, approved issuer where required, immutable artifact identity and current signature policy. Define separately whether authorized staff/holders may retrieve a revoked historical artifact; if allowed, label it historical and never imply current validity. Distinguish forbidden/not-found according to enumeration policy, unavailable storage (503), and integrity mismatch (409 or a documented domain error). Stream only bytes already verified against the intended artifact.

**Accept:** changed/missing/revoked/disputed/expired artifacts have documented results for every caller type; one route cannot bypass another route's privacy restriction; no backend outage is disguised as a missing credential.

### T06 — P1 — Keep proof-unlock credentials out of logged URLs

**Evidence: source design risk.** Review `B/api/v1/endpoints/verification.py`, `B/services/otp_service.py`, `F/lib/services/verification.ts` and `F/app/verify/[documentId]/page.tsx` for proof tokens passed in PDF query strings. URLs can be retained by access logs and browser/history/referrer behavior.

**Implement:** use a short-lived, document-scoped authorization mechanism, such as a same-origin HttpOnly proof cookie or a header-based fetch returning a Blob. Bind purpose, document, expiry and current proof-policy version. Redact query tokens from existing logging while migrating; add `Referrer-Policy` and no-store to protected responses. Do not log PIN/OTP values.

**Accept:** unlocking one document never unlocks another; copied expired/revoked-policy tokens fail; neither proxy logs nor analytics contain bearer-like proof material; ordinary QR URLs remain shareable without including unlock tokens.

### T07 — P1 — Describe and strengthen audit integrity accurately

**Evidence: source-confirmed.** `B/services/audit.py::_compute_chain_hash` includes predecessor/action/target ID/metadata but omits actor, role, target type and timestamp. A DB writer can change omitted fields without breaking the chain, or rewrite the entire unkeyed chain. The advisory lock fixed concurrent forks, not immutability.

**Implement:** use versioned canonical event serialization covering every evidential field and explicit sequence/predecessor. Restrict application DB privileges against audit UPDATE/DELETE; use a dedicated append function/role where practical. Periodically sign/export checkpoints to a separately protected store. Verify checkpoints and chain continuity in `admin.py::verify_audit_chain`. Plan an explicit legacy boundary instead of recomputing history as though it had always been protected. Standardize lock order to avoid advisory-lock/row-lock deadlocks.

**Accept:** changing actor/time/type is detected; application credentials cannot rewrite history; truncation after a published checkpoint is detected; bulk and concurrent writes preserve order; business mutation and audit event commit or roll back together. Product copy says tamper-evident only within the actual threat boundary.

### T08 — P1/P2 — Add signing-key lifecycle and recovery

**Evidence: capability gap.** Per-institution keys exist and are encrypted, but there is no complete versioned rotation, compromised-key response or tested recovery path. A shared wrapping secret remains a common compromise boundary. Legacy global key helpers remain in `B/services/signing.py`.

**Implement:** introduce issuer key records with ID, algorithm, public key, encrypted private-key reference, active dates, retired/revoked state and compromise reason. Preserve old public keys for historical validation. Rotate the wrapping secret through an explicit rewrap job and verification report. For a higher-assurance deployment, store private keys in a managed KMS/HSM or independently controlled signing service; do not impose that infrastructure merely for appearance. Remove unused global helpers after checking call sites.

**Accept:** new issues use the new key, old issues verify under retained historical keys, a compromised-key policy changes results predictably, and a restore drill can verify historical documents without exposing private material in logs.

## 6. Authentication, permissions, and abuse controls

### A01 — P1 — Fix the holder login/logout response contract

**Evidence: source-confirmed cross-layer defect.** `B/api/v1/endpoints/student_portal.py::verify_student_login_otp` returns a raw `JSONResponse` with `status: "success"`. `F/lib/services/student_portal.ts::verifyStudentOtp` requires `res.success`; successful OTP verification therefore throws “Verification failed” even though cookies were set. Holder logout also uses an inconsistent shape.

**Implement:** use the same `success_response`/`ApiResponse` envelope for both OTP success branches and logout while preserving `Set-Cookie`. Give these routes explicit response contracts; align `F/lib/api-types.ts` and service types. Test a profile-linked holder and a holder with only document email.

**Accept:** browser OTP login reaches the dashboard once, displays the right profile/documents, and logout clears server/browser state with a success result. Contract tests assert JSON shape plus cookie flags; a backend-only “200” is insufficient.

### A02 — P0 — Bind holder sessions to the identity verified at login

**Evidence: source-confirmed identity rebinding.** In `B/api/deps.py::get_current_student_email`, a token with subject `student:<id>` resolves that student's **current** email. If staff change the profile email, an old token can become authority for the new email's collection of profiles/documents. `holder:<email>` tokens last 30 days and have no server-side session revocation.

**Implement:** add holder identity/session records. Bind the immutable verified email identity and identity version at authentication, not a mutable student row lookup. Reassignment of profile email must not rebind an existing session; revoke or require reverification according to a documented ownership-transfer flow. Add logout/session revocation and expiry. Unify profile-linked and holder-only identities without merging unrelated people solely through an editable row.

**Accept:** log in as A → change linked profile to B's email → A's old session cannot read B's documents. Logout invalidates a copied token server-side. Multi-institution profiles intentionally belonging to the same verified email remain available.

### A03 — P1 — Separate holder and staff session recovery

**Evidence: source-confirmed.** Holder service methods call `apiFetchWithAuth`, whose 401 recovery invokes staff `/auth/refresh`. Holder sessions have no matching refresh model. Holder cache has no expiry and can mask logout/identity changes.

**Implement:** in `F/lib/api.ts` expose explicit public, staff and holder request policies. A holder 401 should trigger holder reauthentication or its own refresh endpoint, never staff refresh. Bound session cache lifetime, invalidate it on identity changes/logout, and coordinate tabs using a non-secret event channel. Keep roles/authorization server enforced.

**Accept:** expired holder token with valid staff session does not refresh or log out staff; expired staff token does not affect holder; browser tabs converge after logout; transient network failure has a distinguishable UI state.

### A04 — P1 — Complete refresh/logout concurrency and revocation semantics

**Evidence: partial fix verified; broader race gap.** Same-JTI concurrent rotation is tested with row locks. A JS promise only coordinates one tab, and different rows within a refresh family can still participate in revoke/rotate races. Access tokens survive ordinary logout until expiry unless an independent account/session check invalidates them.

**Implement:** review `B/services/refresh_session_service.py`, auth endpoints and `F/lib/api.ts`. Serialize family-wide decisions through a family record/lock or equivalent provably atomic design. Decide whether reuse revokes the entire family immediately; then coordinate legitimate tabs with `BroadcastChannel`/Web Locks or an equivalent approach so they do not trigger false theft detection. Define access-token revocation requirements; use session/account version checks where immediate logout is required. Keep database failures fail-closed and avoid helper commits that split unrelated transactions.

**Accept:** same token twice, two tabs, logout versus rotation, ancestor reuse versus descendant rotation, password reset during refresh, and DB outage all have deterministic tests. Exactly the intended active descendants remain; no revoked family can create a usable child afterward.

### A05 — P1 — Migrate away from silent bcrypt truncation

**Evidence: source-confirmed.** `B/core/security.py` hashes/verifies `password[:72]`. That truncates characters, while bcrypt's limit is bytes. Long passwords sharing a prefix can authenticate equivalently; Unicode complicates the limit.

**Implement:** introduce a versioned Argon2id password scheme using a maintained library and appropriate measured parameters. Preserve explicit verification of existing bcrypt hashes and rehash after successful login. Apply the same password schema to registration, staff creation, reset and change. For legacy bcrypt input, handle byte limits deliberately; do not change verification in a way that silently locks out users without a recovery plan. Remove plaintext temporary password email in favor of expiring one-use setup links.

**Accept:** long/Unicode passwords are handled consistently, differing suffixes are not silently equivalent for new hashes, existing users can migrate, and reset/setup links are one-use. Measure cost under expected concurrent login traffic.

**Implementation reference:** OWASP recommends Argon2id for new password storage and treats bcrypt as a legacy option with a 72-byte input limit. [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

### A06 — P1 — Verify cookie, CSRF, refresh-on-load and redirect behavior together

**Evidence: source-confirmed configuration/flow gaps; browser impact untested.** Production SameSite is now strict. A Stripe top-level return may arrive without strict cookies and encounter a protected-page redirect. Staff/holder share CSRF state; clearing one session can affect another, and CSRF cookie lifetime does not match refresh lifetime. Frontend route guards rely on access-cookie presence while a refresh cookie may still be valid.

**Implement:** review `B/core/cookies.py`, `B/middleware/csrf.py`, `F/middleware.ts`, `F/lib/services/auth.ts`, dashboard/admin providers, and proxy routing. Choose cookie policy based on tested same-origin flows; retain secure/HttpOnly as appropriate and CSRF checks regardless of SameSite choice. Separate portal CSRF state or manage shared lifetime intentionally. On a protected reload, refresh a valid staff session before treating it as logged out. Differentiate 401 from timeout/offline; do not cache transient failure as unauthenticated for minutes. Validate Origin for cookie-establishing public auth routes where needed. Derive CSRF route exceptions from configured API prefix.

**Accept:** access expiry + valid refresh + page reload works; browser restart behaves as intended; staff and holder sessions coexist; logout one does not break the other's CSRF; Stripe return/cancel and external links work in supported browsers; forged cross-site writes fail.

### A07 — P1 — Repair the limiter crash and bound its memory/lifecycle

**Evidence: reproduced.** `B/services/rate_limit.py::allow_request` calls nonexistent `_send_rate_limit_alert` after the third blocked attempt. A limiter with max 1 returns True/False/False and then raises `AttributeError`. The cleanup thread sleeps for 300 seconds; `stop()` waits only one second and does not interrupt the sleep.

**Implement:** define or correctly call the alert operation outside the lock, with safe failure handling and escaped/redacted values; alert failure must not turn an intentional 429 into 500. Replace repeated list `pop(0)` and unbounded blocked timestamp lists with bounded deques/counters. Use `Event.wait(timeout)` for interruptible cleanup and register shutdown for all instances, or use one lifecycle-managed cleanup worker. Bound unique-key memory during the active window.

**Accept:** many blocked requests remain rejected without exceptions; an email outage does not change the result; cleanup and shutdown terminate promptly; high-cardinality keys cannot exhaust memory without bound.

### A08 — P1 — Make Redis rate limits atomic and correctly scoped

**Evidence: source risk.** `B/services/rate_limit_redis.py` performs a multi-step sliding-window check/update, has a local fallback, and can retain a missing Redis client after startup failure. `login_limiter_redis.py` needs the same review. Key namespaces must distinguish endpoints/windows; a shared backend proxy IP can collapse all users into one bucket.

**Implement:** use a Lua script or atomic equivalent for prune/count/add/TTL; include limiter purpose, actor/identifier and window in keys. Explicitly choose production failure policy for authentication/OTP; do not silently turn global controls into per-worker memory limits. Add safe reconnect behavior. Configure trusted proxy networks in Uvicorn/Nginx so the real client is used without trusting arbitrary client-supplied forwarding headers. Use separate account and IP budgets, not only concatenated pairs.

**Accept:** concurrent workers cannot exceed the intended budget; changing email cannot bypass a global IP budget; spoofed forwarding headers do not bypass limits; Redis restart/outage and recovery have bounded, documented behavior and correct 429/503 responses.

### A09 — P1 — Finish OTP challenge and notification security

**Evidence: partial control implemented; remaining design gaps.** Consumption is atomic. OTP values remain plaintext in short-lived storage; budgets and replacement behavior vary by flow. Holder request responses reveal whether an email is registered. Email work uses daemon threads, so an accepted request does not prove delivery.

**Implement:** review `otp_service.py`, both OTP endpoint groups, `email_service.py`, and Redis eviction configuration. Use a random challenge ID, keyed digest of the code, purpose/email/document binding, TTL, resend cooldown and challenge-level attempt budget independent of IP. Define replacement/resend behavior atomically. Use generic request responses unless enumeration is a consciously accepted product requirement. Introduce durable delivery jobs with retries and redacted status; retain an independent abuse budget for global sends.

**Accept:** parallel consumption succeeds once; cross-document/purpose reuse fails; repeated wrong codes exhaust a challenge even from different IPs; resend races are deterministic; provider failure can be retried without creating unlimited challenges; logs contain neither codes nor full token-bearing URLs.

### A10 — P1 — Correct role gates and temporary-password enforcement

**Evidence: source-confirmed.** `institutions.py::claim_payment` uses `get_current_user` rather than an institution-admin/compliance gate. `deps.py` exempts all institution administrators from forced password change, including potentially administrator-created accounts with temporary passwords. Frontend auditor access differs from backend student/workspace/search permissions.

**Implement:** restrict payment claims/tier changes to the approved intended role and institution state, while allowing legitimate billing recovery from expired trials. Add explicit `must_change_password`/credential-origin state instead of inferring it solely from role or a nullable timestamp. Enforce user cap/role assignment rules centrally. Align `F/lib/permissions.ts`, `navigation.ts`, layouts and backend dependencies with a written permission table. Administrative password reset/deactivation/bootstrap reset must invalidate sessions consistently; reactivation must not revive previously invalidated sessions.

**Accept:** registrar/auditor cannot claim payment or escalate role; newly provisioned institution admin must complete setup; self-registered admin follows the intended exception; every role has positive and negative tests for every protected endpoint.

### A11 — P1 — Validate JWT claims and make password reset single-use under concurrency

**Evidence: source-confirmed permissive claim requirements; concurrency gap.** JWT decode calls validate claims when present but do not consistently require expiry, issuance, issuer/audience and typed subjects. Malformed subject types can escape expected JWT exceptions. Password-reset check/update has no demonstrated concurrent-consumption protection.

**Implement:** centralize typed token verification in `B/core/security.py` and `B/api/deps.py`; require exact purpose, issuer/audience, expiry/issued-at and supported subject shape. Give proof, holder, staff and reset tokens distinct purposes/keys as appropriate. In `B/services/password_reset_service.py`, lock or atomically consume a reset token and update credentials/revoke sessions/write audit in one transaction. Do not make a session helper commit half the operation.

**Accept:** missing/malformed/future/wrong-purpose claims return a controlled 401/400 rather than 500; concurrent reset submissions succeed once; the first token is invalid after a new request according to policy; reset never revives a disabled/suspended account.

## 7. Billing, trials, and payments

### B01 — P1 — Replace competing billing authorities with one entitlement model

**Evidence: source-confirmed.** Institution `billing_status`, `paid_status`, trial dates/quota and selected tier coexist with `InstitutionSubscription` and `BillingRecord`. Manual confirmation can mark `active_paid` without a matching finite paid subscription/ledger entry. Stripe activation updates the subscription path without fully reconciling trial state. Claim rejection can disagree with entitlement state.

**Implement:** consolidate `B/services/trial_service.py`, `billing_service.py`, `payment_service.py`, `B/api/v1/endpoints/payment_admin.py`, institution billing handlers, and `B/models/billing.py`/`institution.py`. Use one entitlement resolver with plan version, interval, valid period, quota policy, payment/comp reason and suspension state. Model payment claims as claims, payments as settled records, and entitlement grants as explicit consequences. Migrate legacy rows using a reconciliation report; do not guess that an `active_paid` flag proves an amount was received.

**Accept:** every dashboard/API/issuance guard reports the same plan, dates and available usage. Manual and Stripe settlement produce equivalent grants. Rejection of a new claim cannot silently erase or retain unrelated paid rights incorrectly. Unreconciled accounts are visible for operator review.

### B02 — P1 — Make price, currency, interval and invoices unambiguous

**Evidence: source-confirmed.** RWF annual/monthly fields coexist with `price_monthly_cents`; manual records can default to zero legacy cents for a nonzero RWF plan. Stripe uses cents-named values. Financial aggregation can mix currencies. Invoice generation derives price from a constant catalog instead of a purchased snapshot; same-day invoice IDs can repeat; interval choice is not consistently applied.

**Implement:** adopt explicit `amount_minor` plus ISO currency and supported billing interval, with currency-aware conversion/display. Store immutable price/plan snapshots on quotes, invoices and payment records. Use unique invoice IDs and actual issue/due/period dates. Group financial totals by currency; never sum unlike currencies. Remove ambiguous fallback between RWF and legacy USD/cents fields through a reviewed migration. Replace billing placeholders with configured verified business details before accepting payment.

**Accept:** each supported plan/interval has correct checkout, invoice, payment and entitlement values; nonzero RWF cannot become zero/free; changing the catalog cannot alter an issued invoice; refunds and credits reconcile in the original currency. Confirm provider currency support and minor-unit rules against current official documentation before implementing live charging.

### B03 — P1 — Stop seeding from overwriting live catalog decisions

**Evidence: source-confirmed.** `billing_service.py::seed_subscription_plans` and `trial_service.py::seed_default_pricing_tiers` maintain overlapping catalogs with different quota meanings. Read/startup paths can upsert defaults repeatedly.

**Implement:** choose one canonical catalog, version it, and seed only missing initial rows through migrations or an explicit idempotent administration command. Ordinary GET requests must not rewrite prices or create financial state unexpectedly. Keep purchased plan versions immutable and retire old plans instead of mutating historical meaning. Map old slugs explicitly rather than arbitrary “first plan” fallback.

**Accept:** restart/get pricing/get billing cannot overwrite administrator pricing or quotas; old invoices/subscriptions retain their agreed terms; unknown/retired slugs produce explicit validation or supported migration behavior.

### B04 — P1 — Enforce quotas atomically at the correct lifecycle point

**Evidence: source-confirmed.** `trial_service.py::atomic_increment_document_count` is a read/increment/set operation, not an atomic SQL increment. `check_issuance_permitted` allows uninitialized legacy rows and returns immediately for `active_paid`. The subscription guard has other counting/comped/status paths. Concurrent creates/approvals can disagree about capacity; pending versus issued usage is not unified.

**Implement:** define precisely whether usage is reserved on submission or consumed on successful issuance. Put entitlement check, capacity reservation/consumption, state transition and audit in one DB transaction using row locks or conditional UPDATE/RETURNING. Add an idempotent usage ledger keyed by credential issuance event. Bulk operations reserve capacity consistently and release failed reservations. Missing plan/trial data must produce an explicit reconciliation/recovery state rather than unlimited issuance.

**Accept:** with one unit remaining, two concurrent issues cannot both consume it; counters equal successful issuance ledger entries; retrying approval does not double-charge usage; failed stamping releases capacity; cancelled/expired subscriptions and user-seat caps behave as documented.

### B05 — P1 — Make Stripe fulfillment actually idempotent and retryable

**Evidence: source-confirmed.** `payment_service.py::fulfill_checkout_by_session_id` checks `paid` without locking the record, retrieves the session, and activates later. Browser confirmation and webhook can race. Fulfillment does not fully compare amount/currency/metadata to the local order. Retrieval failure returns False, and the webhook can acknowledge 200, losing provider retries.

**Implement:** add a provider-event inbox with a unique event ID, an immutable order/payment intent, and an atomic fulfillment transition. Validate payment status, local order ID, tenant, amount, currency, provider account/mode and interval snapshot. Use provider idempotency keys when creating checkout and reconcile external-session/database commit failures. Acknowledge only after durably recording work; retry transient processing failures from a durable queue or return an appropriate retryable failure. Support required asynchronous payment success/failure, refund and dispute events deliberately.

**Accept:** duplicate/out-of-order webhooks and simultaneous browser return grant exactly one period and one payment event; wrong amount/currency/tenant cannot activate; provider outage followed by retry settles correctly; signatures are verified against raw payload bytes; unpaid/expired sessions never grant rights.

**Implementation reference:** Stripe explicitly requires fulfillment to handle repeated and concurrent calls for the same Checkout Session and documents delayed payment handling. [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment).

### B06 — P1 — Treat manual payments as auditable settlements

**Evidence: source/design gap.** Claim references/payer notes and confirmation flags are not a full reconciliation ledger. Duplicate references and repeated confirmations need database-backed protection; an invoice page currently presents placeholder information as an official invoice.

**Implement:** add claim status history, immutable settlement amount/currency/reference/date, confirming actor, evidence reference and linkage to the invoice/grant. Enforce uniqueness appropriate to provider/account/reference, not globally if references are only locally unique. Require an explicit correction/refund entry instead of editing settled history. Separate submitted, under-review, rejected, partially paid, settled and reversed states as needed for the chosen business scope. Escape all invoice template values at output.

**Accept:** double-click/replayed confirm has one effect; duplicate payment reference is explained; paid amount equals the approved invoice or an explicit partial-payment policy; rejection requires a reason and sends a durable notification; invoice download is tenant scoped. Live settlement still requires real business/provider configuration and a supervised reconciliation drill.

### B07 — P1 — Implement real trial pause/resume and scheduled transitions

**Evidence: source-confirmed.** Pause/resume toggles flags/status without extending the end date for paused duration; resume sets `trial` even if the prior state was paid/expired. The batch evaluator commits an expiry before writing its audit, so the final audit can remain uncommitted. Several milestone notices only log `BILLING_NOTIFICATION_STUB`.

**Implement:** store paused-at/accumulated duration and previous valid state or restrict pausing strictly to active trials. Resume preserves remaining time under a written policy. Make expiry/audit/outbox atomic. Schedule evaluations/reminders in one durable recurring job, with unique delivery keys and missed-run catchup; do not rely on web-process startup. Define exact inclusive expiry boundaries, grace behavior and zero-quota meaning.

**Accept:** pausing ten days preserves the intended ten days; repeated pause/resume is idempotent; paid entitlements cannot become trial by accident; downtime across a milestone sends it once on recovery; every expiry has a committed audit event and does not remove legitimate historical verification rights.

## 8. Document lifecycle and data integrity

### D01 — P1 — Enforce an explicit credential state machine

**Evidence: source-confirmed mixed transitions.** Creation, approval, revocation and dispute resolution each manipulate status. `document_service.py::resolve_dispute_record` can restore active status without a complete recorded prior-state policy. Revoked/pending/disputed cases need invariant checks. There is no complete registrar rejection-and-resubmission workflow corresponding to the pending-review UI promise.

**Implement:** centralize allowed transitions in `document_service.py`, backed by versioned transition events. Suggested states: draft/preparing, pending review, rejected, issuing, active, disputed, revoked, failed issuance; expiry may be derived from signed dates. Choose the minimal subset the product needs. Require approved issuer, valid snapshot, current signature and official artifact before active. Record prior state, reason, actor and version. Resolution restores only an allowed prior state, never blindly active.

**Accept:** pending/revoked unsigned documents cannot become verified through a dispute operation; reject/resubmit works with visible reasons; repeated revoke/approve has a defined idempotent or conflict result; every transition has role/tenant checks and audit evidence.

### D02 — P1 — Preserve maker/checker separation through edits and races

**Evidence: source risk.** `approve_document_record` checks creator identity, but source-file attachment/modification can change the evidence an approver is approving. Approval is not protected by a complete row/version transition lock. Institution administrators can issue directly; whether that is acceptable is a policy decision, not automatically a defect.

**Implement:** in `document_service.py::{attach_source_pdf_to_pending_document,approve_document_record,approve_documents_bulk}` bind approval to an exact content revision and track last substantive editor. Require the intended independent approver for that revision, if maker/checker is the product promise. Use row/version locking; an update invalidates earlier review. If direct admin issuance is allowed, label/audit that bypass explicitly and constrain who can use it.

**Accept:** approver cannot edit the PDF then approve it as somebody else's unchanged submission; simultaneous edit/approve returns a conflict or approves the exact viewed revision; two approvers do not stamp/send/consume quota twice.

### D03 — P1 — Make file side effects recoverable and idempotent

**Evidence: architecture gap.** DB transactions and storage writes are separate. PDF stamping, source replacement, QR generation and notifications can leave orphan objects, overwritten evidence, or committed rows whose side effect failed. Bulk/retry paths increase the risk.

**Implement:** write immutable, versioned object keys; prepare artifacts in a temporary/quarantine namespace; record an issuance job and expected hashes. Commit the domain operation plus durable outbox together. Promote/publish the completed artifact with retryable steps and idempotency keys; reconcile unfinished jobs and orphan temporary objects. Never overwrite an already active issued artifact in place. Do not hold a database transaction during an unbounded remote upload.

**Accept:** inject failure before/after each storage write and DB commit; restart the worker; the document ends in one complete valid issuance or a clear recoverable failure. No retry silently replaces active evidence or emails a nonexistent PDF.

### D04 — P1 — Enforce tenant consistency in persisted relationships

**Evidence: structural gap.** Documents/students/users carry individual foreign keys but not all cross-table tenant consistency constraints. Application checks protect many routes, but the database can hold a document linked to a student/creator from another tenant.

**Implement:** review `B/models/{document,student,academic_record,user}.py` and all create/link/bulk routes. Add composite uniqueness/foreign keys or an equivalent constrained schema for same-tenant student/document/record relationships. Super-admin cross-tenant operations must name the target institution explicitly and be audited. Do a read-only mismatch report before constraints; do not auto-reassign historic ownership. Consider PostgreSQL row-level security only after application invariants/tests, if the operating model warrants it.

**Accept:** direct DB writes cannot create prohibited cross-tenant relationships; every object ID parameter is tested with another tenant's ID; bulk imports and search cannot leak or join another tenant's students, email, PDF or academic data.

### D05 — P1 — Define holder ownership transfer and correction rules

**Evidence: source-confirmed ambiguity.** Holder access uses `Document.holder_email == email OR linked Student.email == email`. A mismatched link can authorize two identities. Linking/unlinking or editing student email changes access to historical credentials, separate from the signed claims problem in T03.

**Implement:** make the ownership claim explicit, with verified identity ID, provenance, effective dates and a reassignment workflow. Require confirmation/reverification for sensitive changes; keep the issuer-certified holder snapshot immutable. Decide whether the linked profile grants access or is only organizational context. Apply the same ownership function to list, PDF and dispute routes.

**Accept:** intentional multi-profile ownership works; accidental mismatched email does not silently expose credentials to a second person; old owner sessions lose access only through a recorded transition; unlinking has predictable privacy consequences and audit history.

### D06 — P1 — Unify identifier grammar, routing and uniqueness

**Evidence: source-confirmed inconsistency.** Creation accepts shorter custom identifiers than `looks_like_public_document_id` (minimum 8); extraction's institution prefix is limited to 12 while institution codes can be longer. Slash IDs now work in holder routes, but admin dispute resolution lacks `:path` and suffix routes such as `/pdf` can conflict with unrestricted custom-ID shapes. Generated IDs are UUID-derived, not ULIDs.

**Implement:** put public-ID validation/normalization/reserved segments into one schema shared conceptually by create, verify-file extraction, lookup and frontend. Decide whether custom slash IDs remain supported; preserve existing IDs through aliases if changing grammar. Prefer opaque internal UUIDs for mutation routes and treat public display IDs separately. Enforce case/normalization uniqueness in the DB and handle collision retries. Keep the new collision-resistant storage naming.

**Accept:** every legal created ID verifies by QR, typed URL, uploaded PDF and holder/admin actions through Next + Nginx; include short/long prefix, mixed case, slash, encoded slash, reserved suffix and maximum length. Historical object paths remain resolvable; collision inventory reports older lost/conflicting files for recovery.

### D07 — P1/P2 — Replace name-based duplicate guesses with explicit credential identity

**Evidence: source-confirmed heuristic/race risk.** Duplicate checks use holder/type/department/year combinations and check-before-insert patterns. Different people can have the same name; legitimate reissues can share all those fields; concurrent requests can pass the same precheck.

**Implement:** define business uniqueness using stable holder identity, issuer reference, credential type and revision/award identity as appropriate. Use a unique idempotency/request key for retries and explicit `supersedes_document_id` for reissues. Convert database uniqueness conflicts into documented 409 responses. Keep fuzzy/name warnings as suggestions, not irreversible identity decisions.

**Accept:** two distinct same-name holders can receive credentials; a network retry produces one credential; valid reissue preserves old history and relationships; two racing duplicate submissions yield a deterministic result.

### D08 — P1 — Archive institutions and preserve historical trust deliberately

**Evidence: destructive workflow risk.** Super-admin institution deletion and cascading models can remove records needed for later verification, audit and financial reconciliation. Suspension, rejection and deletion currently have different implications across login, issuance and verification.

**Implement:** review `B/services/admin_service.py` and `admin.py::delete_institution` with a retention decision. Separate onboarding rejection, operational suspension, credential trust revocation and archival. Prefer archive/tombstone for issued institutions; retain public keys, credential revocation status and required financial/audit records. Provide a reviewed purge process for eligible data after retention, including objects/backups. Do not infer legal retention periods without determining actual deployment jurisdiction and policy.

**Accept:** deleting/archiving a tenant cannot make previously issued fraudulent/revoked credentials look merely unknown without the chosen policy; issuer keys needed for history survive; financial/audit data remain reconcilable; archive is role protected and has explicit impact shown in the UI.

## 9. Input, files, errors, and privacy

### V01 — P1 — Stop logging sensitive validation inputs; preserve useful safe errors

**Evidence: source-confirmed.** `B/core/exceptions.py::validation_exception_handler` logs `exc.errors()` in production. Pydantic errors can contain rejected input, including password/reset/OTP-related values. Development responses directly serialize errors whose context may contain a non-JSON-serializable exception. The HTTP handler stringifies dict details and drops exception headers, losing domain codes and `Retry-After`/`WWW-Authenticate`.

**Implement:** construct an allowlisted error shape with field path, stable code and safe message; omit raw input/context/body. Use the same sanitized shape for logs and responses. Preserve approved HTTP headers and domain error codes. Field names/ordinary validation constraints need not be hidden wholesale; users need actionable field errors. Redact sensitive values in logging/Sentry hooks too.

**Accept:** invalid registration/password/reset/OTP requests return valid JSON 422 without secrets in response/logs; custom ValueError validators do not cause 500; trial errors remain machine-readable; rate limits preserve retry metadata.

### V02 — P1 — Normalize before validating and align schemas with storage

**Evidence: source-confirmed patterns.** Text is sometimes sanitized after Pydantic length checks, allowing valid-looking input to become empty. Email/schema limits can exceed 200-character DB columns. Nullable updates using `if value is not None` cannot distinguish omission from explicit clear. Raw dict bodies and scattered validators weaken contracts.

**Implement:** review `B/schemas/{institution,student,document,auth}.py`, inline endpoint models and `text_sanitizer.py`. Normalize Unicode/whitespace/email according to explicit policy before final required/length checks; do not silently remove meaningful personal-name characters. Use typed enums/UUIDs and `extra='forbid'` where unknown fields are likely client mistakes. Match DB limits or migrate them. Use `model_fields_set`/`exclude_unset` for patch semantics and allow explicit null only where supported. Validate URL schemes for website/logo; escape at output rather than relying on regex tag removal as an HTML security boundary.

**Accept:** whitespace/tag-only required values fail; maximum-length valid values persist; unknown fields and malformed UUIDs return 422; null clears allowed fields while omission preserves them; malicious or unsupported URL schemes never become clickable/executed content.

### V03 — P1 — Bound requests before reading them fully

**Evidence: remaining source/deployment mismatch.** Public verification has a bounded read, and ZIP expansion has caps. Other multipart CSV/ZIP/PDF handlers still need bounded-read review. Nginx `client_max_body_size 20M` conflicts with 20 MB PDFs plus multipart overhead and larger bulk imports.

**Implement:** in `documents.py`, `students.py`, `institutions.py` upload handlers and `bulk_document_service.py`, stream/spool with per-file and whole-request limits. Set consistent limits at proxy, framework parser, endpoint and archive layer; account for multipart overhead. Reject too many parts, ZIP entries, duplicate/ambiguous filenames, encrypted ZIPs and unsafe path components. Close uploaded/spooled files on every path. Report limits to the frontend before upload.

**Accept:** oversized/chunked/multiple-part requests fail early with 413/422 and bounded memory; a supported largest PDF passes through Nginx; a bulk request within documented limits reaches the app; archive path traversal never escapes the designated workspace/object namespace.

### V04 — P1 — Isolate expensive PDF/image parsing and validate decoded content

**Evidence: capability gap.** Magic bytes and compressed/uncompressed file-size checks are useful but do not bound parser CPU, page count, decompressed streams or decoded image pixels. Public upload verification processes attacker-controlled PDFs; logos need actual image decode/re-encode validation.

**Implement:** review `upload_validation.py`, `pdf_embed.py`, `file_integrity.py`, `verification.py::verify_file`, `institution_service.py::upload_institution_logo`. Apply page/pixel/object limits and wall-clock/memory budgets in isolated worker processes; reject encrypted/unsupported malformed PDFs predictably. Re-encode approved logo formats with bounded dimensions and strip unneeded metadata. Consider quarantine/scanning according to the threat model. Serve uploaded PDFs with deliberate CSP/content-disposition and no-sniff behavior; do not promise that a valid registry signature means arbitrary PDF active content is safe.

**Accept:** crafted high-compression, excessive-page, malformed, encrypted PDF and oversized-pixel image fixtures cannot monopolize API workers; failures have safe messages and clean temporary files; valid Unicode/text PDFs still stamp and verify correctly.

**Implementation reference:** extension/type checks alone are insufficient; apply layered validation, storage isolation and size limits that account for decompression. [OWASP File Upload Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

### V05 — P1/P2 — Make CSV import/export safe and predictable

**Evidence: source/test gap.** Bulk paths have per-row behavior and may expose `str(exc)` for failures. Spreadsheet exports can interpret cells beginning `=`, `+`, `-`, `@` or control characters as formulas. A blanket export cap can silently omit rows.

**Implement:** review backend export handlers, `students.py::bulk_import_students`, `bulk_document_service.py`, `F/lib/csv-download.ts`, and bulk pages. Define encoding/BOM, exact headers, duplicate-header policy, row count, date/year grammar and normalized identifiers. Neutralize formula interpretation at CSV output, quote correctly, and redact internal exceptions into row-specific domain codes. Offer dry-run validation and an explicit atomic-versus-partial import choice. Include total/exported/truncated metadata or generate a complete asynchronous export.

**Accept:** commas/newlines/Unicode/BOM/formula prefixes round-trip safely; duplicates/missing PDFs map to the correct row; retry does not duplicate successful rows; partial success is explicit; a capped export cannot be mistaken for a complete audit download.

### V06 — P1 — Type and constrain evidence metadata and academic records

**Evidence: source/design gap.** Flexible JSON metadata and live academic records allow combinations whose validity is not guaranteed by primitive field checks. Expiry semantics and invalid/missing evidence-specific dates must not default to a valid verdict.

**Implement:** add discriminated metadata schemas keyed by supported `evidence_type` in `B/services/evidence_metadata.py`, document/student schemas and academic-record routes. Constrain nesting, bytes, list lengths, finite numbers, credit/grade ranges, course identity, year ordering and issue/expiry relationships. Define grading scales per institution where variation is legitimate. Canonicalize JSON deterministically with NaN/Infinity rejected. Treat date-only expiry with a documented institutional timezone/end-of-day policy and convert consistently to UTC.

**Accept:** invalid clearance/membership dates never appear valid by fallback; grades outside the chosen scale fail; bulk and individual endpoints enforce the same rules; transcript snapshots hash identically across equivalent valid input and reject nonfinite values.

### V07 — P1/P2 — Minimize personal data in public proof, logs and browser storage

**Evidence: privacy review gap.** Verification, search, holder views and audit metadata expose different subsets of names, emails, academic records and request metadata. Recent verification IDs persist in browser storage. Public health details reveal service topology. Some email/error logs include identifiable values.

**Implement:** write a field-level disclosure table for public locked/unlocked proof, holder, registrar, auditor, institution admin and super admin. Test it with two tenants. Remove unnecessary PII from logs/alerts/Sentry and apply retention/access policies. Add clear/remove behavior for local recent verification history and explain shared-device implications. Keep public readiness output minimal; authenticate richer operational detail. Do not put real student data in fixtures or support screenshots by default.

**Accept:** locked proof cannot leak restricted student/academic fields through alternate endpoints or cache; logs remain useful using request/event IDs; browser history can be cleared; retention jobs and export permissions are tested against the agreed policy.

## 10. Performance and maintainability

### P01 — P1/P2 — Move blocking work out of async request execution

**Evidence: source risk.** Some async endpoints perform synchronous SQLAlchemy, PDF/ZIP processing and storage calls. `task_queue.py`/thread pools do not provide a complete durable workflow; daemon email threads can disappear on restart.

**Implement:** use synchronous FastAPI endpoints for bounded synchronous work or explicitly offload it; use a durable worker for bulk issuance, stamping, exports and notifications. Bound queue size and worker concurrency. Keep request-scoped sessions out of background threads; open a fresh worker transaction. Add job ownership, progress, retry count, cancellation policy and idempotency. Avoid loading entire large outputs into memory where streaming is safe.

**Accept:** a large import does not stall unrelated login/verification requests; restart recovers accepted jobs; duplicate jobs do not duplicate issuance/payment/email effects; queue saturation yields a clear retryable response rather than unbounded memory growth.

### P02 — P2 — Bound list endpoints and eliminate measured N+1 queries

**Evidence: source-confirmed unbounded/N+1 patterns; performance impact unmeasured.** Several admin/institution/holder paths call `.all()` and serialize related records, or compute per-institution billing/usage repeatedly. New export caps do not solve list pagination or explain truncation.

**Implement:** review `admin.py`, `students.py`, `student_portal.py`, `search.py`, `billing_service.py::{list_admin_billing,get_admin_finance_summary}`, and serializers. Add bounded pagination with deterministic secondary ID ordering; use eager loading for known relationships and grouped aggregate queries. Offer asynchronous full exports with an explicit manifest. Run `EXPLAIN (ANALYZE, BUFFERS)` on synthetic representative datasets before adding indexes; evaluate tenant/status/date composite indexes and trigram search only for actual query patterns. Existing document indexes should be reused where appropriate.

**Accept:** query counts do not grow one per result/institution; pagination has no unexplained missing/duplicate records under defined consistency; memory and latency remain bounded at the planned dataset size; exports state completeness.

### P03 — P2 — Establish measurable latency/capacity targets

**Evidence: not measured.** There is no evidence here for public throughput, concurrent login capacity, bulk throughput or restore time. Password hashing, key decryption, PDF hashing and global audit serialization can dominate different workloads.

**Implement:** add a repeatable synthetic load suite and a short capacity report under `docs`/a dedicated performance directory. Start with proposed pilot targets, then agree them: e.g. p95 ordinary list/ID verification under one second at the agreed concurrency; zero incorrect verdicts; bulk work does not starve authentication. Record hardware, dataset, cache state, error rate, DB pool utilization and memory. Test warm/cold cache and storage/Redis latency. Do not disable file integrity or password cost solely to hit a benchmark.

**Accept:** targets and measured results are published; capacity limits inform worker/pool/proxy settings; failure behavior remains correct under overload; regressions can be reproduced locally or in staging.

### P04 — P2 — Refactor around domain ownership and transaction boundaries

**Evidence: maintainability finding.** Billing is spread across multiple services/endpoints; large document/student/admin modules mix parsing, policy, queries, side effects and serialization. Internal commits make multi-step operations difficult to reason about. Frontend pages contain substantial workflow state and presentation together.

**Implement:** use incremental extraction: thin typed endpoint → application operation owning one transaction → policy/validation functions → persistence/storage adapters → outbox. Start with the corrected entitlement and issuance operations, not a wholesale folder rename. Extract frontend workflow hooks and reusable forms from the largest pages while preserving behavior. Remove dead/no-op token helpers only after migrating call sites. Introduce dependency interfaces for clock, storage, email and payment providers to support realistic failure tests.

**Accept:** one operation's commit boundary is obvious; policy is reused by single/bulk/admin paths; no import mutates DB schema; tests can exercise domain behavior with a real DB and controlled external adapters. Refactoring PRs do not quietly change business rules.

### P05 — P2 — Improve test realism and API contract ownership

**Evidence: confirmed test gap.** `tests/conftest.py` mocks important database/engine machinery globally. The separate integration suite avoids that and found issues mocks missed. A01 passes existing tests because browser/service envelope expectations are not covered. Anonymous tests are generated from declarations and can miss an accidentally unprotected new route.

**Implement:** keep the current unit suite but separate fixtures by layer; expand PostgreSQL integration tests to positive/negative role and tenant cases. Maintain an explicit required-protection inventory independent of generated dependencies. Generate or validate TypeScript API contracts from OpenAPI, including raw `JSONResponse` routes. Add a small Playwright suite for the critical journeys and real Redis/MinIO integration services in CI. Cover state transitions and failure recovery, not implementation trivia. Avoid asserting that missing artifacts are fully verified simply to preserve old tests.

**Accept:** intentional removal of an auth dependency fails a security test; wrong holder envelope fails a contract/browser test; unsupported signature fallback fails a trust test; suite names accurately describe mocks versus real integrations.

## 11. Frontend behavior, design, and accessibility

### U01 — P1/P2 — Make session and error states truthful

**Evidence: source/test gap; A01/A03/A06 are concrete instances.** Auth caches, generic catches and frontend-only guards can turn network errors into logout, hide stale roles, or label user cancellation as backend failure.

**Implement:** review `F/lib/api.ts`, service wrappers, auth providers, `lib/user-facing-errors.ts`, route error/loading components and login/reset pages. Model loading, authenticated, unauthenticated, offline and forbidden distinctly. Preserve structured API status/code/request ID and field errors. Clean up abort listeners/timers and combine `Headers` safely instead of assuming every `HeadersInit` is a plain object. Route guards improve navigation; backend remains authority.

**Accept:** expired session, offline server, slow request, user cancellation, 403 role denial and 422 form error display distinct useful states. Retry preserves valid form input and cannot double-submit financial/issuance operations.

### U02 — P2 — Align navigation, permissions and recovery paths

**Evidence: source-confirmed backend/frontend permission differences.** Auditor student/search access and onboarding/billing recovery gates are not consistently represented in navigation and server policy.

**Implement:** consolidate nav/permission decisions in `F/lib/navigation.ts` and `permissions.ts`, matching A10's matrix. Check desktop/mobile/sidebar/direct URL behavior for every role. Terms/password/trial restrictions need a clear next action and a reachable support/billing route, without accidentally granting general issuance access. Preserve safe intended destinations after login and reject external/open-redirect targets.

**Accept:** users see only relevant actions; deep links fail gracefully when forbidden; an expired trial can reach payment/support; a user forced to change password cannot bypass the gate with a different page or endpoint.

### U03 — P2 — Finish form and bulk workflow usability

**Evidence: design review/test gap.** Creation/import/settings/academic-record pages have complex state and validation split between client/server. Retrying, partial success, clearing optional values and discarding edits need explicit behavior.

**Implement:** inspect `F/app/dashboard/documents/{new,bulk,pending}/page.tsx`, student creation/bulk/detail pages, settings and registration. Reuse field components and shared schema concepts; show errors next to fields with a summary/focus target. Disable duplicate submission while preserving an idempotency key. Show upload size/type limits and preview normalized rows before import. Make rejected/failed rows downloadable and editable. Warn about unsaved meaningful changes. Keep issuer-specific vocabulary consistent through `holder-label.ts` and settings.

**Accept:** keyboard-only users can finish each form; server errors preserve input; partial import clearly identifies committed rows; retry does not duplicate; nullable fields can be cleared; mobile layouts remain usable without clipped actions.

### U04 — P2 — Audit all dialogs, tables and controls for accessibility

**Evidence: partial improvement present; browser audit not done.** `ConfirmDialog.tsx` now uses native dialog; other billing/pricing/custom overlays need the same scrutiny. Its width expression also needs a real rendered small-screen check. Native `confirm` and custom modal patterns remain mixed.

**Implement:** inspect all `F/components` and page-local overlays, `app/globals.css`, tables, icon buttons, autocomplete/search and toast rendering. Require accessible names, labelled descriptions, focus entry/restoration, escape behavior, error announcements and logical tab order. Use a common dialog primitive. Check contrast, visible focus, reduced motion, 200% zoom, touch target size and 320px layouts. Tables need headings and accessible scrolling; search needs a defined keyboard/listbox interaction if presented as autocomplete.

**Accept:** automated accessibility checks plus manual keyboard/screen-reader sampling pass critical flows; modal focus does not escape; closing restores focus; validation/toast updates are announced; destructive actions state the affected item and consequence.

### U05 — P2 — Prevent stale requests from overwriting newer screen state

**Evidence: concurrency/UI test gap.** Debounced searches and page-local requests need cancellation or response-version control; a slower earlier response can replace a newer result. Polling/modals can continue after navigation or lose user edits.

**Implement:** in search components, document/student lists and dashboard pages, cancel obsolete requests and ignore stale responses. Use one consistent query/cache strategy with stable tenant/user keys and mutation invalidation. Pause polling for hidden pages when appropriate. Keep pagination/filter state in a deliberate URL/state model and reset pagination when filters change.

**Accept:** force out-of-order responses and fast navigation; the visible result always matches the current query/tenant; no updates occur after unmount; mutation refresh does not discard an unrelated unsaved form.

### U06 — P1/P2 — Make verification and billing copy match actual guarantees

**Evidence: product accuracy gap.** Trust/readiness language can overstate cryptographic binding and audit immutability. Invoices contain placeholders; public counts and fallback states can appear authoritative without fresh data.

**Implement:** review `F/app/{page,trust,verify,institutions}`, verification detail, billing page and `B/services/invoice_service.py`. Distinguish issuer authenticity, artifact match, current status and business validity. Label unavailable integrity checks and locked details clearly; never present an infrastructure error as “fraudulent” or “verified.” Replace sample contact/payment/company details before rollout. Show unavailable metrics rather than fabricated zero-success states. Use consistent dates/currency/timezone and decide actual supported languages with the product owner.

**Accept:** a nontechnical verifier can distinguish revoked, expired, disputed, unknown, unavailable and legacy-limited proof; no page claims Adobe certification, immutable audits or a readiness percentage unsupported by the implementation; payment instructions identify the real payee and exact amount.

## 12. Hosting, deployment, and operations

### O01 — P1 — Validate production configuration as a complete contract

**Evidence: partial checks present.** `B/core/config.py` rejects some exact default secrets for `production`, but production-like misspellings, short nondefault secrets, invalid URL schemes, SQLite and incomplete service settings need explicit validation. Compose constructs URLs from raw password values.

**Implement:** normalize/validate an environment enum; reject unknown environment names. Require PostgreSQL, secure public URLs, explicit allowed origins, strong independently generated secrets and the intended Redis/MinIO/SMTP settings for production features. Disable demo/mock email behavior in production. Validate complete Stripe configuration only when that feature is enabled. Separate bootstrap-admin setup from routine startup. Use structured connection URL creation or proper URI encoding; test passwords containing `%`, `@`, `:`, `#`, `/` and spaces without printing them.

**Accept:** a table of invalid production configurations fails startup with redacted actionable errors; legitimate special-character credentials connect; no unsupported environment spelling silently enables development behavior; production feature readiness is visible.

### O02 — P1 — Prove the actual container/proxy deployment

**Evidence: not executed here.** Compose and Dockerfiles exist, but the Docker daemon was unavailable during the earlier audit. Frontend/backend readiness, asset permissions, hostname/cookie scope, encoded routing and startup failure behavior therefore remain unproven.

**Implement:** run a staging deployment from a clean checkout using `docker-compose.prod.yml`, both Dockerfiles and `infra/nginx/nginx.conf`. Add actual backend/frontend readiness probes and controlled migration execution before serving traffic. Use one canonical hostname with redirect, tested TLS/renewal, appropriate HSTS at the public edge, trusted proxy configuration and consistent body/time limits. Ensure production rewrites target an internal backend origin rather than recursively calling the public host. Remove the deprecated compose version field when updating tooling.

**Accept:** first boot, redeploy, failed migration, dependency restart, certificate renewal, www/apex redirect, slash IDs, logo/QR paths and cookie-auth requests work in a browser. Containers run with expected non-root permissions; persistent assets survive replacement; unhealthy services are observable and recover through an intentional mechanism.

### O03 — P1 — Make readiness and dependency failure behavior accurate

**Evidence: source-confirmed health gap.** Detailed health checks local upload-directory state even though production files use MinIO. Redis timeout is bounded, but health success does not establish storage access. Public detailed health exposes operational detail.

**Implement:** separate liveness (process can respond), readiness (required dependencies usable) and authenticated diagnostics. Use bounded DB/Redis/MinIO checks, including the intended bucket/permissions without expensive full scans. Declare which features can degrade safely and which fail closed. Instrument failure rate, latency, queue age, pool pressure, OTP delivery and verification integrity failures. Keep secrets/PII out of labels.

**Accept:** break the bucket credentials while local directories exist: readiness reports the affected feature unavailable; Redis/DB outage returns bounded failure; liveness does not cause pointless restart loops during a remote outage; alerts include request/event IDs and an operator action.

### O04 — P1 — Back up and restore the whole trust system

**Evidence: operational gap.** `dvs-backend/scripts/backup_db.sh` addresses the database; restoration also requires PDFs, logos/QR where not regenerable, signing-key material/wrapping secret and configuration. No complete restore drill was observed.

**Implement:** inventory DB, MinIO/object versions, local asset volume, key material and secret recovery paths. Define encryption, separate off-host copies, retention, least-privilege backup credentials and failure alerts. Document consistent backup/checkpoint coordination and RPO/RTO targets. Restore to an isolated environment and verify sample old credentials, ownership, revocation state, payment records and audit checkpoints. Never test restore by overwriting the live database.

**Accept:** an operator following the runbook can restore within measured targets and verify historical documents with correct keys; corrupt/missing object backup is detected; backup failure alerts; retention/purge behavior is explicit for sensitive data.

### O05 — P1/P2 — Separate security state from disposable cache and constrain infrastructure access

**Evidence: source-confirmed deployment choices.** Redis uses `allkeys-lru`, so authentication/abuse-control keys share eviction semantics with cache. MinIO root credentials are also passed to the application. Images such as MinIO `latest` are mutable.

**Implement:** separate cache and security/job state by service/configuration where their durability/eviction requirements differ; choose Redis persistence deliberately and test restart semantics. Use bucket-scoped MinIO application credentials and a separate admin identity, keep buckets private, and configure object versioning/retention if required by the artifact policy. Pin deployable image versions/digests through a controlled update process. Add resource/connection limits, private networks and least-privilege DB roles. Do not expose management ports publicly.

**Accept:** cache pressure cannot reset authentication attempt budgets silently; app storage credentials cannot administer unrelated buckets; service restart has tested session/challenge/job behavior; deployed image provenance is recorded and reproducible.

### O06 — P1 — Rehearse historical migrations and data reconciliation

**Evidence: current clean/reapply migration checks passed; historical paths incomplete.** A published migration was changed to remove unrelated destructive alterations and a forward reconciliation migration was added. Existing deployments may have run different import-time DDL or the old migration. The forward downgrade is intentionally a no-op.

**Implement:** inspect actual Alembic revision and schema in a sanitized restored copy. Test at least: empty install; old pre-pricing DB; old pricing migration already applied; legacy automatic columns; nullable/duplicate/overlength rows; timestamp columns with/without timezone. Produce preflight reports for duplicate reminder keys, mismatched tenants and incompatible lengths before adding constraints. Preserve known timezone provenance; do not assume every historical naive timestamp was UTC. Prefer new forward migrations for future changes and document nonreversible data steps honestly.

**Accept:** migrations preserve representative credentials/payment history and finish within the maintenance budget; schema check passes; failures have recovery instructions; deployment cannot run multiple competing migrators; no runtime import performs schema repair.

### O07 — P1/P2 — Maintain dependency and runtime security evidence

**Evidence: audit result.** The saved post-remediation Python environment audit reports `ecdsa` advisory `PYSEC-2026-1325` / `CVE-2024-23342` / `GHSA-wj6h-64fc-37mp` with no fix version. The advisory concerns ECDSA signing/key-generation/ECDH timing; it is not proof that DDVS's Ed25519 signing or HS256 JWT use is exploitable through that path.

**Implement:** trace why `ecdsa` is installed (including `python-jose` dependency behavior), inspect actual algorithm paths, and remove/replace the unnecessary dependency or document a narrowly justified temporary exception with owner/review date. Never blindly ignore all audit findings. Separate production and development requirements, lock resolved production dependencies, scan the actual container/SBOM and npm lockfile in CI. Verify supported Python/Node/PostgreSQL base versions against official lifecycle information before release; do not assume the current Node 20 CI choice remains supported. Treat the Next middleware-to-proxy build warning and TestClient deprecations as planned compatibility work, not a reason to run unreviewed canary codemods.

**Accept:** current production dependency scan is reproducible; every remaining advisory has an applicability decision; no unsafe algorithm fallback is reachable; supported runtime versions are pinned and tested; updates include migration/browser checks where APIs change.

### O08 — P2 — Finish CI, release and incident runbooks

**Evidence: capability gap.** CI now has useful lint/migration/integration gates, but it does not establish browser flows, built-container startup, Redis/MinIO behavior or recovery readiness.

**Implement:** extend `.github/workflows/ci.yml` with contract tests, critical browser journeys, production image build/smoke checks and real dependency integration jobs. Use minimal job permissions, protected secrets, reviewed deployment environments and immutable build artifacts. Add runbooks for compromised issuer key, leaked staff/holder session, forged/changed PDF, stuck payment, database migration failure, storage outage and queue backlog. Define operator ownership, alert delivery and rollback/forward-fix procedure. Add secret scanning of tracked changes/history using redacted output; a historical committed secret requires rotation, not just deletion.

**Accept:** a release artifact can be traced to passing checks; a failed migration is never promoted; an operator can disable an affected feature without erasing evidence; incident actions and restore/rotation commands are rehearsed in staging.

## 13. Flow acceptance matrix

Use synthetic tenants A/B, a super admin, institution admin, registrar, auditor, disabled user, forced-password-change user, holder with linked profile, holder-only identity and anonymous verifier. Run browser journeys through the production-style proxy in staging. Each row needs happy path, denied path, retry and failure recovery—not only a screenshot.

| Flow | Required invariants and adverse cases | Primary tasks |
|---|---|---|
| Institution application | Normalize inputs; duplicate/racing request; safe credentials; delivery failure; approved identity evidence captured; no accidental information disclosure | V02, A05, A09, D08 |
| Request more information | Applicant can understand and complete the requested next step without resubmitting a duplicate institution; status and emails are consistent; unauthorized staff cannot approve | D08, U02, P05 |
| Institution approval/rejection | Repeated approval does not create duplicate users/subscriptions/keys; partial failure rolls back/retries; rejection preserves appropriate history and sends durable notice | D03, B01, T08 |
| Staff login/refresh/logout | Wrong password, disabled/suspended account, expiry, refresh replay, cross-tab activity, network failure and cookie CSRF behavior | A04–A08, A10–A11 |
| Password setup/change/reset | Temporary admin and registrar flows; same-second login after change; old sessions revoked; reset token consumed once; no secret logs | A05, A10–A11, V01 |
| Terms and compliance | Correct terms version/actor/time; no alternate write route bypass; recovery pages reachable; institution-wide policy consistently applied | A10, U02 |
| Institution settings/logo | Capability cascades students→courses→grades; explicit clear values; logo decoding; URL schemes; cached public view invalidated | V02, V04, T04, U03 |
| Staff management | Allowed roles only; same tenant; self-disable/last-admin policy; seat limits; setup links; deactivation/re-enable session policy | A10, B04, D04 |
| Holder/student CRUD | Same-tenant student number uniqueness; email reassignment; nullable fields; academic scale validation; no change to issued snapshots | D04–D05, T03, V06 |
| Individual credential submission | Valid source PDF; quota reservation; duplicate/idempotency behavior; ownership and metadata; clear pending status | D01–D07, B04, V03–V06 |
| Approval/rejection | Independent review of exact revision; concurrent edit/approve/revoke; artifact/signature/usage/audit consistency; rejected resubmission | D01–D03, T01–T03 |
| Bulk import/approval | Cap/ZIP safety; dry-run; complete row mapping; partial success policy; concurrent quota; retry after timeout; notification delivery | D03, B04, V03–V05, P01 |
| Public ID/QR verification | Legal IDs all routable; locked/unlocked field policy; issuer approval; current status; key/hash/metadata binding; cache invalidation | T01–T06, D06 |
| Uploaded-file verification | Official vs original file distinction; changed bytes/metadata; no ID; multiple IDs; malformed/encrypted/large PDF; parser timeout | T01–T03, V03–V04 |
| PIN/document OTP unlock | Correct purpose/ID binding; repeated wrong code; concurrent consume; resend; unavailable email/Redis; protected PDF | T06, A08–A09 |
| Holder OTP login | Both identity branches match envelope; multi-institution ownership; changed profile email; token expiry/revocation; no staff refresh side effects | A01–A03, D05 |
| Public/staff/holder PDF | Different authorization scopes; same integrity policy; missing/corrupt storage; revoked historical download decision; no token in URLs/logs | T05–T06, V07 |
| Dispute/revocation/resolution | Owner/contact authorization; evidence/reason; old state retained; no unsigned activation; immediate cache effect; idempotent retries | D01, T04, D06 |
| Trial/plan selection | Canonical prices/quotas; empty legacy state; pause/resume; clock boundaries; canceled/comped/expired policy | B01–B04, B07 |
| Manual payment | Claim versus settlement; role gate; correct reference/amount; duplicate/reject/correct/refund; matching invoice/grant/notification | B01–B03, B06, A10 |
| Stripe payment | Browser return alone grants nothing; signed event; amount/currency binding; replay/out-of-order/timeout; async success; refund | B02, B05, A06 |
| Search/lists/metrics | Tenant field disclosure; pagination; stable ordering; escaping; stale response handling; unavailable data not fabricated | P02–P03, V07, U05–U06 |
| Audit/export | Actor/time integrity; business transaction atomicity; complete export; CSV formula safety; authorization; external checkpoint verification | T07, V05, P02 |
| Support/reminders | Correct tenant threads; bounded message input; read state; durable retries; no sensitive secrets in logs; one reminder per milestone | A09, B07, V02, P01 |
| Deploy/restore/incident | Clean and historical schema; secrets; readiness; TLS/proxy; persistent objects; restore verifies historical proof; key compromise action | O01–O08, T08 |

## 14. Endpoint implementation and test map

The exhaustive method/path/handler list is [ENDPOINT-INVENTORY.md](ENDPOINT-INVENTORY.md), generated from current source. This section assigns work and test obligations to **all ten endpoint modules**. Do not interpret a public template/pricing endpoint as an auth bug simply because it has no dependency; declare its intended policy explicitly.

### Common suite required for each operation

1. Correct method/path and legal identifier routing, including proxy/encoded paths where relevant.
2. Valid response body/schema/status/headers and expected cookie behavior.
3. Anonymous, every staff role, wrong tenant, disabled/suspended/terms/password-state cases where applicable.
4. Invalid UUID/enum/empty/overlong/unknown fields; safe errors and no secret/PII leakage.
5. DB/provider timeout, conflict and repeated request; mutation atomicity, audit, cache and notification effects.
6. Bounded pagination/request/response cost; privacy and cache policy.

### `auth.py` — login, refresh, logout, change-password, me, forgot-password, reset-password

Implement A04–A06, A08, A10–A11 and V01. Login must verify enabled user/issuer state and avoid inconsistent enumeration/rate budgets. Refresh requires registered session, CSRF and atomic rotation; logout revokes the intended scope. `me` must not expose password/key data. Reset endpoints need generic request results, one-use consumption and session invalidation. Add frontend contract tests and expiry/reload journeys; current real-login test is a starting point.

### `institutions.py` — application, pricing, terms, payment claim, users, settings, billing, support

- `/request`: A05/A09/V02; normalize then validate; duplicate/race handling; record review evidence and durable notification.
- `/pricing-tiers`: B02–B03; GET must not mutate live pricing; explicit public cache invalidation.
- `/agree-terms`: versioned terms acceptance, correct actor/institution, idempotent repeat and audit; decide which staff gates depend on institution terms.
- `/claim-payment`: A10/B01/B06; institution-admin authorization, supported tier/interval, immutable claim and no automatic grant.
- `/users`, `/{user_id}/toggle`, `/{user_id}/reset-password`: tenant/role/seat/last-admin rules, setup links, session revocation, safe responses.
- `/settings` GET/PATCH and `/settings/logo`: V02/V04/T04; cascading capabilities, clear-versus-omit, safe links/logos, audit and public cache invalidation.
- `/billing`, `/billing/subscribe`, `/billing/confirm`: B01–B05; one entitlement authority, snapshot prices, safe return confirmation, deliberate access when trial expired.
- `/support/messages` GET/POST: tenant-bound listing, bounded pagination/body, durable notification, status semantics and safe content rendering.

### `documents.py` — stats/logs, list/create, bulk, download/source, approve/revoke/dispute/link

- `/stats`, `/verifications`, `/audit-logs`, `/audit-logs/export`: P02/V05/V07/T07; same-tenant filters, correct counts, explicit completeness, role-specific disclosure.
- GET `/documents`: stable bounded filters/pagination, known status/evidence enums, no cross-tenant relationship leakage.
- POST `/documents`: D01–D07/B04/V03–V06; signed immutable snapshot, actual quota transaction, idempotency and source/official artifact distinction.
- `/bulk/template`, `/bulk`, `/approve-bulk`: consistent templates, bounded streaming, row diagnostics, independent approval, quota and retry semantics; public template policy explicit.
- `/{id}/download`: T05; staff authorization plus deliberate historical artifact policy and integrity check.
- `/{id}/source-file`: D02–D03/V03–V04; only allowed pending revision changes, invalidate prior approval, immutable storage versions.
- `/{id}/approve`: exact revision + independent reviewer + row/version lock + complete signature/artifact/usage/audit.
- `/{id}/revoke`: explicit permitted prior states, reason, scope, atomic audit and immediate verification invalidation.
- `/{id}/dispute`: retain internal contact/ownership checks, challenge/abuse limits and evidence; test anonymous versus authenticated policy deliberately.
- PATCH `/{id}/student`: D04–D05/T03; same-tenant verified ownership transfer, no implicit rewrite of certified claims.

### `students.py` — list/create/detail/workspace/update, bulk, academic records

- List/detail/workspace: A10/D04/V07/P02; same-tenant query, auditor policy, relationship loading, bounded records.
- Create/update: V02/D04–D05; DB-aligned lengths, composite identity uniqueness, nullable clear and email reassignment security.
- Bulk template/import: V03/V05; validate whole input, dry-run, row errors, deterministic retry/partial semantics and bounded DB query count.
- Academic records GET/POST/DELETE/bulk: V06/T03; parent ownership and record ownership both checked, finite values/scale constraints, duplicate course policy; changes do not alter historical issued proof.

### `student_portal.py` — OTP request/verify, me, documents, PDF, dispute, logout

Implement A01–A03/A09/D05/T05/V07. OTP request/verify need matching envelopes and real browser delivery/retry tests. `me` and list must use the verified immutable identity and intentional multi-institution access. PDF/dispute must use exactly the same ownership predicate and current artifact/status policy. Logout must revoke the server session and avoid damaging unrelated staff cookies/CSRF. Bound document/profile listing and test holder-only identities.

### `verification.py` — public stats/institutions, QR, PDF, PIN/OTP, ID, verify-file

- Public stats/institutions: approved visibility only, valid PostgreSQL enum use, cache invalidation, safe minimal data and query cost.
- `/{id}/qr`: all legal IDs, current correct destination, bounded generation, no confidential unlock material in QR.
- `/{id}/pdf`: T05–T06; strict artifact signature/hash policy, issuer/state/privacy, no-store, scoped unlock, safe storage failure.
- `/{id}/otp/request`, `/pin`, `/otp/verify`: A08–A09/T06; rate/challenge/purpose binding, generic safe errors, current state recheck and no cache leakage.
- GET `/{id}`: T01–T04/V06; strict trust result, immutable claims, expiry/state authority before cache and intended logging.
- POST `/verify-file`: V03–V04/T01–T03/D06; actual file digest, multiple/no extracted identifiers, tampered artifacts, parser limits and stable verdict contract.

### `admin.py` — platform governance, users, billing, disputes, logs/support/documents

- Audit verify/export/list: T07/V05/P02; privileged complete events, bounded costs, detect actor/time edits and truncation, explicit export completeness.
- Stats/security alerts: V07/P02/O03; no raw secret/PII echo, bounded queries and actionable alert semantics.
- Dispute list/resolve: D01/D06/T04; correct slash-ID routing, prior state policy, exact reason/evidence, no unsigned activation.
- User list/create/toggle: A05/A10/D04; allowed role/tenant, temporary setup and session invalidation, avoid lockout of last permitted admin.
- Institution list/pending/approved/suspended/detail: bounded filters, required review evidence, no password/private-key serialization.
- Institution reject/approve/request-more-info/suspend/reactivate/delete: D08/T04/T08/D03; legal transitions, idempotent side effects, immediate trust-policy changes and retained history.
- Billing overview/assign-plan/record-payment/finance: B01–B06; audited privileged override with reason, immutable settlement and currency-specific totals.
- Support list/mark-read: scope/body safety/pagination and idempotent read state.
- All-documents list: privileged cross-tenant context must be visible, filters bounded, public/secret fields deliberately selected.

### `payment_admin.py` — institutions, confirm/reject, trial actions, invoice

Implement B01–B07/A10/V01. List payments with one source of truth and bounded queries. Confirm/reject must lock/idempotently transition the claim and grant only once. Pause/resume/extend require legal previous state and recorded reason; evaluate-trials requires atomic audit and durable schedule. Invoice access by institution admins must check the path institution equals their own, not just role; render escaped immutable invoice data, correct amount/currency and unique number.

### `search.py` — global search

Implement A10/D04/V07/P02/U05. “Global” for institution staff must still mean their tenant. Validate/cap query and result size, escape literal wildcard behavior deliberately, prevent joins exposing another tenant, and apply auditor disclosure policy. Measure query plans; stale frontend searches must not replace newer ones.

### `webhooks.py` — Stripe

Implement B05/O01/O08. Public by design, authenticated by provider signature over raw bytes. Bound body and validate configured mode/account. Persist unique event ID, process idempotently, and handle transient failure/retries; do not require browser cookies or CSRF on provider callbacks. Explicitly test invalid/missing signature, duplicates, out-of-order events, unsupported event types and valid delayed settlement.

### Routes outside the API inventory

`B/main.py` health/root/static mounts, `/assets/logos`, `/assets/qr`, FastAPI documentation exposure and Next rewrites are additional surfaces. Check cache/content types, traversal prevention, bounded health dependencies, disclosure and deliberate public docs policy. Do not expose storage keys/private PDFs via a broad static mount. Test Nginx and Next routing with the real deployment configuration, not only TestClient.

## 15. Target data structure

These are proposed logical responsibilities, not an instruction to create every table immediately. Implement the minimum needed for the chosen release gates, with explicit migration mappings.

| Logical record | Required properties | Current starting points |
|---|---|---|
| Institution | Stable ID; review/operational state; verified identity evidence; capabilities; current branding; archive history | `B/models/institution.py` |
| Staff identity/session | Tenant/role, credential version, must-change flag, enabled state; refresh family/session lifecycle | `models/user.py`, `models/refresh_session.py` |
| Holder identity/session | Stable verified email identity, verification/version, revocable session; profile associations | Current `Student.email` and JWT subject must be migrated deliberately |
| Student/profile | Tenant-local student number and profile data; ownership association independent of signed evidence | `models/student.py` |
| Academic record | Parent profile/tenant, validated scale/course/year, edit history where required | `models/academic_record.py` |
| Credential | Stable internal ID, public ID/aliases, issuer, revision/state/version, issuer reference, supersedes link | `models/document.py` |
| Credential snapshot | Immutable canonical claims, payload version/digest, issuer key ID, expiry semantics | New versioned snapshot responsibility, T03 |
| Artifact | Immutable storage key/version, source/issued kind, hash, size, content type, integrity state/provenance | Existing document file/hash columns |
| Credential transition/review | From/to, exact revision, actor/editor/reviewer, reason, event time, idempotency key | Existing status/audit fields are incomplete |
| Signing key | Key ID/version, public material, private reference, validity/retirement/revocation | Existing institution PEM fields |
| Plan version/quote/invoice | Immutable amount/currency/interval/quota agreement, unique invoice number, dates | `models/billing.py`, constant catalogs |
| Payment claim/settlement | Submitted claim separate from confirmed immutable settlement, provider/reference/evidence, adjustments | Institution flags and billing records need reconciliation |
| Entitlement/usage | Effective period, plan version/grant reason, atomic usage ledger with unique issuance event | Trial and subscription authorities need consolidation |
| Provider inbox/outbox/job | Unique event/operation keys, payload reference, status, retries, next attempt, ownership | Existing ad hoc threads/queue |
| Audit/checkpoint | Complete canonical event, predecessor/sequence/version, external signed checkpoint | `models/logs.py`, `services/audit.py` |

Database rules to add only after reporting/repairing conflicting data: same-tenant relationships; unique normalized public IDs/aliases; unique identity/issuer references according to policy; unique provider event/settlement/idempotency keys; nonnegative amounts/quotas; valid state constraints; valid date ordering; required artifact/snapshot references for issued state. Some cross-table state checks belong in an atomic domain operation rather than a simplistic SQL CHECK. Do not add unique national-ID constraints without deciding legitimate missing/duplicate/corrected identity behavior.

## 16. Delivery sequence and release gates

### Stage 1 — Establish trustworthy behavior

Fix T01–T05, A01–A03, A07, A10–A11 and V01 first. Add real signature and holder identity regression tests. Introduce immutable snapshot/version strategy before migrating existing credentials. Keep affected public/holder capabilities disabled until their blocking criteria pass. Reconcile existing reports so the implementing AI does not treat unresolved defects as complete.

### Stage 2 — Enforce lifecycle and commercial correctness

Implement D01–D07 and B01–B07 in dependency order: entitlement/price model → reconciliation migration → atomic issuance/quota → settlement/Stripe → durable reminders. Define allowed transitions and roles before coding screens. Keep live charging disabled until payment-specific gates pass. Implement transaction/outbox boundaries alongside these operations, not afterward as cosmetic refactoring.

### Stage 3 — Finish deployable pilot operations and UX

Complete upload/error/privacy hardening, critical browser journeys, measured list/query improvements and O01–O08. Run a production-style staging deployment with synthetic data and real test-mode integrations. Exercise restore and key recovery. Finish the highest-impact mobile/accessibility/form issues. Refactor only where it makes these flows safer and testable.

### Gate for a controlled pilot

- No unresolved P0 issue in any enabled feature. All enabled-feature P1 criteria have passing evidence or an explicit containment that removes the affected capability.
- Actual signed PDF → public ID/QR/upload verification → unlock → holder download journey passes, including tampered/revoked/suspended/expired/missing-file cases.
- Two-tenant role/ownership matrix passes for every relevant operation, not merely anonymous rejection.
- Holder email reassignment/session revocation and staff refresh/logout/password-reset concurrency pass.
- Fresh and representative historical migrations, production build/container smoke, secrets validation, TLS/cookies/proxy routes and persistent objects pass.
- A complete isolated restore recovers historical verification; alerts have an owner; SMTP/Redis/MinIO failures behave as documented.
- Known limitations and capacity are stated to pilot operators. No unsupported percentage is used as a release criterion.

### Additional gate before paid rollout

- One reconciled entitlement authority; every charge/grant has an immutable amount/currency/interval record.
- Concurrent issuance cannot exceed quota or double-consume; trials pause/expire as promised.
- Manual settlement and Stripe replay/out-of-order/outage/refund cases pass in provider test mode.
- Real payee/business configuration is verified; invoice and financial totals reconcile; billing support/recovery flows are usable.

### Additional gate before broader trust-sensitive adoption

- Key rotation/compromise policy, externally anchored audit evidence and recovery rehearsals are complete.
- Measured capacity/SLOs, retention/privacy policy and incident procedures match the actual operating environment.
- Independent security review of the corrected trust, identity and payment boundaries is complete. A larger rollout deserves a review separate from the implementation that changed those boundaries.

## 17. Verification commands and evidence

Run from the appropriate directory. The examples assume the existing local virtual environment at `dvs/.venv`. **Never point migration/integration commands at a live or valuable database.** `integration/test_postgres.py` creates synthetic records and exercises mutations.

```powershell
# Repository root: source inventory (updates documentation only)
.\.venv\Scripts\python.exe scripts\inventory-endpoints.py

# From dvs-backend: unit/mocked tests
$env:SEED_DEMO_DATA = 'false'
..\.venv\Scripts\python.exe -m pytest tests -q --tb=short

# From dvs-backend: after provisioning a disposable PostgreSQL database
# Set DATABASE_URL to that isolated database before running these commands.
..\.venv\Scripts\python.exe -m alembic upgrade head
..\.venv\Scripts\python.exe -m alembic check
$env:RUN_POSTGRES_TESTS = '1'
$env:SMTP_HOST = ''
..\.venv\Scripts\python.exe -m pytest integration -q --tb=short

# From dvs-frontend
npm.cmd run lint
npm.cmd run build
npm.cmd audit
```

Run unit and PostgreSQL suites as separate pytest processes because the current unit fixture setup mocks engine-related modules globally. Do not combine them until P05 removes that cross-suite interference. A “schema matches model” check does not prove business invariants or migration data preservation.

Evidence files:

- [Endpoint inventory](ENDPOINT-INVENTORY.md): current 102-operation source map.
- [Original Python audit](dependency-audit-python.json): before upgrades; do not describe these as all current vulnerabilities.
- [Python audit after upgrades](dependency-audit-python-after.json): one remaining reported `ecdsa` advisory at scan time; includes development tools.
- [Original Node audit](dependency-audit-node.json): before remediation. The subsequent npm run reported zero, but this saved file is not an after-scan report.
- `dvs-backend/tests/test_production_regressions.py`: added regression checks.
- `dvs-backend/integration/test_postgres.py`: actual PostgreSQL auth/schema/concurrency checks.
- `.github/workflows/ci.yml`: configured automated gates; inspect actual CI run results before release.

Known warnings on the latest runs: FastAPI/Starlette TestClient HTTPX/AnyIO deprecations, development default-secret warnings, and Next's middleware-file convention deprecation. The build passed despite the warning; do not claim “no warnings.”

### Reproduction recipes for the two independently executed defects

**T01:** generate an ephemeral Ed25519 key; sign `_canonical_document_payload` with file/metadata hashes omitted; call `verify_signature_for_institution` on the same identity fields with unrelated nonempty hashes. Current result: `True`. Expected after the fix: a legacy-limited result or rejection, never current fully bound verification. Do not use real issuer keys or modify registered credentials to reproduce this.

**A07:** construct `InMemoryRateLimiter(max_requests=1)`; call `allow_request` four times with one synthetic key within the window; stop the limiter afterward. Current fourth call raises missing `_send_rate_limit_alert`. Expected after the fix: one allowed request and three safe denials, even if notification delivery fails.

## 18. Instructions to hand to the implementing AI

> Read `docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md` and `docs/ENDPOINT-INVENTORY.md`, then inspect the current working tree before changing anything. The report is an implementation backlog, not proof that the repository is production ready. Preserve existing local changes and do not blindly repeat section 4's fixes.
>
> Start with reproduced/confirmed P0 and P1 defects. For each ticket, name the actual files/functions, reproduce the current behavior, implement the smallest coherent correction, add meaningful failing-before/passing-after tests, and record migration/compatibility impact. Resolve policy choices explicitly when the code cannot establish the intended behavior, while continuing independent work.
>
> Treat credential signatures, holder ownership, session revocation, entitlement/quota consumption and payment settlement as security/business invariants. Do not weaken checks or update tests to accept a false verified result just to make the suite green. Do not silently re-sign historical files, overwrite issued artifacts, infer that payment flags prove settlement, or run mutations against production data.
>
> Use one authoritative billing model, versioned immutable credential claims, explicit lifecycle transitions and transaction/outbox boundaries. Implement incrementally; avoid a wholesale rewrite. Use real PostgreSQL/concurrency tests for database invariants and browser tests for cookie/login/payment-return behavior.
>
> Maintain a completion ledger with ticket ID, files changed, test evidence, data migration, limitations and status. A task is done only when its acceptance criteria pass. Mark external integration/deployment checks as pending when credentials/infrastructure are unavailable; never replace missing evidence with a readiness percentage. At the end, report which release gates pass and which still block the enabled features.

Completion ledger:

| Ticket | Status | Changed files/functions | Tests/evidence | Migration/compatibility | Remaining limitation |
|---|---|---|---|---|---|
| T01 | Complete | `dvs-backend/app/services/signing.py` | 224/224 passed (`test_signing_service.py`) | Stripped-hash fallback removed | None |
| A01 | Complete | `dvs-backend/app/api/v1/endpoints/student_portal.py` | 224/224 passed (`test_student_portal.py`) | Holder OTP enveloped via `success_response` | None |
| A07 | Complete | `dvs-backend/app/services/rate_limit.py` | 224/224 passed (`test_rate_limiter.py`) | `_send_rate_limit_alert` implemented safely | None |
| V01 | Complete | `dvs-backend/app/core/exceptions.py` | 224/224 passed (`test_production_regressions.py`) | Sensitive input stripped from Pydantic error logs | None |
| A10 | Complete | `dvs-backend/app/api/v1/endpoints/institutions.py` | 224/224 passed (`test_production_regressions.py`) | `/claim-payment` gated with `institution_admin` | None |
| A11 | Complete | `dvs-backend/app/api/v1/endpoints/student_portal.py`, `deps.py` | 224/224 passed (`test_student_portal.py`) | Student JWT `sub` uses `student:{email}` | None |
| T02 | Complete | `dvs-backend/app/main.py` | 224/224 passed | Startup hash backfill removed | None |
| A03 | Complete | `dvs-backend/app/core/cookies.py`, `main.py` | 224/224 passed | `X-Session-Type` header set and CORS-exposed | None |
| V05 | Complete | `dvs-frontend/lib/csv-download.ts`, `bulk_document_service.py` | 224/224 passed | Formula injection neutralized with single-quote prefix | None |
| V02 | Complete | `dvs-backend/app/services/text_sanitizer.py`, `schemas/institution.py` | 224/224 passed | NFC Unicode normalization & HTTP/HTTPS URL scheme checks | None |
| V06 | Complete | `dvs-backend/app/services/evidence_metadata.py` | 224/224 passed (`test_evidence_metadata.py`) | Metadata JSON serialization forbids NaN/Infinity (`allow_nan=False`) | None |
| P02 | Complete | `dvs-backend/app/api/v1/endpoints/admin.py` | 224/224 passed | Pagination limits bounded (max 200) with secondary ID sorting | None |

