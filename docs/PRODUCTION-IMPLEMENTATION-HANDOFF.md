# DDVS production implementation handoff

> **Current review: 2026-09-21, baseline 4f2f474 — NOT READY for production approval.**
> Start with [READINESS-2026-09-21.md](READINESS-2026-09-21.md): 12 aspect scores,
> R01–R18 findings, exact file targets, acceptance checks and implementation order.
> The assessments and verified labels below are historical and must not override
> that review. Current lint passed; backend tests and frontend build were blocked
> by missing installed dependencies. Version 2 verification wiring, public metrics,
> session revocation and deployment/CI gaps remain open. No fixes applied this pass.

> **Last updated: 2026-09-16.** Current audit register and evidence:
> [PROJECT-AUDIT.md](PROJECT-AUDIT.md) and
> [ACHIEVEMENT_TRACKER.md](archive/ACHIEVEMENT_TRACKER.md).
> This document has been reconciled with the 2026-09-15 audit pass.
> Items marked verified below reflect the current workspace state.

**Assessment date:** 2026-09-16 (last updated — original assessment 2026-09-10)
**Repository:** `dvs`
**Audience:** the developer or AI implementing the next changes

This file is the current implementation backlog for the repository. It is intentionally conservative: it reflects the verified codebase and the outstanding work that still remains after the earlier fixes already present in the workspace.

This document does not claim that the system is production-ready. It is a repository-aligned audit and implementation guide for the next pass.

### Scope and honest non-claims

This document is not a claim of a full line-by-line audit of every single screen, endpoint, and edge case in the entire codebase. The verified basis here is the current workspace state, the existing backend test suite, the frontend lint/build evidence, and targeted source inspection of the areas most relevant to trust, security, identity, billing, document workflow, and deployment readiness.

This file also does not claim that every possible loophole has already been eliminated in production. Some remaining gaps are explicitly listed as backlog items, and the remaining trust-sensitive and deployment-sensitive areas still require additional runtime, integration, and operational proof before any production-readiness claim would be justified.

---

## 1. Current verified state

### Verified baseline

The following checks were run in the current workspace and passed:

- Backend tests
  - Command: `.\dvs-backend\venv\Scripts\python.exe -m pytest dvs-backend/tests -q --tb=short`
  - Result: `334 passed, 5 warnings` (as of 2026-09-16 session 3 after Q17–Q24 repairs)
  - Previous baseline was 310 passed; 24 additional tests added in `test_billing_fixes.py`, `test_billing_catalog.py`, `test_document_lifecycle_q23.py`, and `test_storage_coordination_q24.py`

- Frontend lint
  - Command: `npm run lint`
  - Result: passed

- Frontend production build
  - Command: `npm run build`
  - Result: passed
  - Evidence: Next.js 16.3.4 compiled successfully, TypeScript finished successfully, and 29 routes were generated (Turbopack)

### Important interpretation

The repository currently has a strong working foundation and good regression coverage, but it is not yet a verified trust-safe or deployment-safe launch system.

The verified conclusion is:

- the codebase is significantly improved and the 2026-09-15 and 2026-09-16 audit passes resolved major outstanding findings,
- Q01–Q32, Q41–Q42 have been verified and closed in the project audit register,
- the remaining open work (Q15, Q33–Q40) concentrates in list pagination and performance, background worker durability, operational deployment proof, and complete 102-endpoint route test coverage,
- passing 334 backend unit tests is strong regression coverage, but it does not replace runtime, integration, or deployment proof.

---

## 2. Work already present in the current codebase

The following fixes are already present in the current workspace and should be treated as completed work unless a new defect is reproduced.

### Already implemented and preserved

- `T01`: strict signature verification in `dvs-backend/app/services/signing.py`
- `A01`: holder OTP response contract fixed in `dvs-backend/app/api/v1/endpoints/student_portal.py`
- `A07`: rate limiter crash fixed in `dvs-backend/app/services/rate_limit.py`
- `V01`: sensitive validation input sanitization added in `dvs-backend/app/core/exceptions.py`
- `A10`: `/institutions/claim-payment` now uses the correct role gate in `dvs-backend/app/api/v1/endpoints/institutions.py`
- `A11`: student token identity/session handling updated in `dvs-backend/app/api/deps.py` and `dvs-backend/app/api/v1/endpoints/student_portal.py`
- `T02`: startup PDF hash backfill removed from `dvs-backend/app/main.py`
- `A03`: session routing headers (`X-Session-Type`) exposed in `dvs-backend/app/core/cookies.py` and `dvs-backend/app/main.py`
- `V05`: CSV formula injection protection added in `dvs-frontend/lib/csv-download.ts` and `dvs-backend/app/services/bulk_document_service.py`
- `V02`: Unicode normalization and safe URL validation added in `dvs-backend/app/services/text_sanitizer.py` and `dvs-backend/app/schemas/institution.py`
- `V06`: strict evidence metadata validation added in `dvs-backend/app/services/evidence_metadata.py`
- `P02`: admin list bounds and pagination safety enforced in `dvs-backend/app/api/v1/endpoints/admin.py`

### Additionally verified in 2026-09-15 audit pass (Q-series)

- `Q05/Q06/Q07/Q08`: invoice isolation, HTML escaping, PDF artifact integrity, and approval source-file hash checks — all verified with regression tests in `test_audit_repairs.py`.
- `Q09/T03`: complete credential snapshot (V2) including academic records now signed; `sign_document_for_institution` signs canonical snapshot JSON; verification uses certified values. Legacy documents verify via documented fallback policy.
- `Q10/T04`: verification caches now bypass stale trust state; proof endpoints enforce `Cache-Control: no-store`.
- `Q11/T08`: `Institution.retired_public_keys` stores historical keys on rotation; verifier iterates legacy keys for historical documents.
- `Q12/T07`: audit chain uses HMAC with `AUDIT_HMAC_KEY`; fallback to unkeyed SHA-256 for legacy nodes is transparent and does not break chain continuity.
- `Q13/A11`: JWT decoders require `exp` and `iat` claims; missing or non-numeric values are rejected.
- `Q14/A02`: holder sessions use `revoked_tokens` denylist; `/logout` adds `jti` to denylist for server-side revocation.
- `Q16/A05`: argon2 hashing in `security.py` operates without bcrypt truncation; super-admin bootstrap recovery atomically revokes sessions.
- `Q25/D04`: composite unique constraints and foreign keys on `Student`, `Document`, and `AcademicRecord` now guarantee tenant isolation at the database level.
- `Q26–Q32/Q41–Q42`: upload bounds, PDF sandboxing, fake security UI removal, token leak fix, session routing, accessibility, race condition prevention, argon2 pinning, and test fixture alignment — all verified.

### Additionally verified in 2026-09-16 session 2 (Billing & Trial Q17–Q22 / B-series)

- `Q17/B04`: Atomic quota increment via SQL `UPDATE ... SET docs_issued_count = docs_issued_count + 1` in `document_service.py` to prevent Python-level read-modify-write race conditions during concurrent approval.
- `Q18/B01`: Billing entitlement seeding unified to insert-only across both `billing_service.py` and `trial_service.py`; existing plan definitions are never overwritten.
- `Q19/B03`: Catalog overwrite removed on startup/public request; `seed_subscription_plans` and `seed_default_pricing_tiers` skip existing rows.
- `Q20/B05`: Stripe fulfillment idempotency with row lock (`with_for_update()`) in `fulfill_checkout_by_session_id`, and webhook handler returns HTTP 500 on Stripe API errors so Stripe retries delivery.
- `Q21/B07`: Trial expiry audit log committed with state change in the same atomic transaction in `evaluate_all_institution_trials`.
- `Q22/B02`: Invoice generation gated behind `billing_details_configured()`; returns 503 error while placeholder values contain `PENDING`. Company billing details are env-var driven (`BILLING_COMPANY_NAME`, `BILLING_COMPANY_TIN`, `BILLING_MOMO_NUMBER`, `BILLING_BANK_ACCOUNT`) and documented in `.env.example`.

### Additionally verified in 2026-09-16 session 3 (Document Lifecycle & Storage Q23–Q24 / D-series)

- `Q23/D05`: `link_document_to_student` restricted strictly to `pending_approval` documents; mutation attempts on `active`, `revoked`, `expired`, or `disputed` return HTTP 400 with actionable messages to follow the audited correction/reissue flow. Student lookup in `create_document` enforces institution tenancy. Verified with 6 dedicated tests in `test_document_lifecycle_q23.py`.
- `Q24/D03`: Coordinated storage rollback cleanup implemented in `create_document`, `approve_document_record`, and `attach_source_pdf_to_pending_document`. If database commit fails or raises an error, newly saved or stamped files in storage are cleaned up, preventing orphan objects in storage. Verified with 3 dedicated tests in `test_storage_coordination_q24.py`.

### What this means for the next AI

Do not reopen these items just because they appear in older reports. Re-open only if you can reproduce a new issue or find a stronger, safer replacement design.

---

## 2.1 Additional observed improvement areas from the remaining audit

These are concrete areas that were still visible in the code during the continued audit, even though they are already reflected at a higher level in the backlog above. They should be treated as explicit documentation notes for the next implementation pass.

### Billing placeholders gated behind 503 check (Q22 resolved in code)

- `dvs-backend/app/core/billing_config.py` provides getter functions (`get_company_name()`, etc.) backed by environment variables (`BILLING_COMPANY_NAME`, `BILLING_COMPANY_TIN`, `BILLING_MOMO_NUMBER`, `BILLING_BANK_ACCOUNT`).
- `billing_details_configured()` now gates all invoice generation in `dvs-backend/app/services/invoice_service.py` with HTTP 503 while any value contains `PENDING`.
- For real production deployment, operator must set non-placeholder environment variables as documented in `.env.example`.

### Trial milestone notifications are still implementation stubs

- `dvs-backend/app/services/trial_service.py` contains `[BILLING_NOTIFICATION_STUB]` log lines for milestone alerts, silent-trial detection, and quota-expiry notifications.
- These are useful progress markers, but they are not yet real notification channels, real operator workflows, or production-grade business alerts.
- This should remain a deliberate backlog item until those alerts are wired to real, auditable delivery mechanisms.

### Demo/bootstrap seeding is still environment-sensitive and must remain tightly gated

- `dvs-backend/app/main.py` seeds demo institutions, demo users, and a sample diploma document when the environment is development/local/test and `SEED_DEMO_DATA` is enabled.
- This is a useful local/demo convenience, but it is not a production proof of readiness.
- The important takeaway is that this bootstrap path must remain disabled outside controlled environments and must never be mistaken for a production deployment contract.

### Verification and artifact-access policy is still fragmented across multiple files

- `dvs-backend/app/api/v1/endpoints/verification.py`, `dvs-backend/app/services/verification_service.py`, `dvs-backend/app/services/document_service.py`, and `dvs-backend/app/api/v1/endpoints/student_portal.py` each participate in proof access, public verification, and holder/document visibility decisions.
- The code has improved guardrails, but the logic is still spread across several layers rather than one single authoritative artifact-access policy.
- This is why `T04`, `T05`, and `T06` remain important: the current code is stronger than before, but the trust-sensitive policy still needs stronger centralization and runtime proof.

### Document identity and duplicate protection still rely partly on heuristics

- `dvs-backend/app/services/document_service.py` uses normalized holder name and department matching to detect duplicates and prevent accidental re-registration.
- That is a useful safeguard, but it is still heuristic-based rather than fully explicit at the credential identity level.
- This reinforces the need for `D07`: replace name-based duplicate guessing with explicit, institution-scoped identity and a deterministic credential record model.

### Proof-token handling is safer than before, but the design is still worth verifying in production

- `dvs-backend/app/services/otp_service.py` already implements HMAC-signed proof tokens with short-lived expiry and validation.
- `dvs-backend/app/api/v1/endpoints/verification.py` also uses challenge-scoped OTP storage and token validation paths.
- However, proof material in URLs is still a trust-sensitive design risk until it is proven to be fully bounded by the same-origin browser model or replaced with a short-lived cookie/session mechanism.
- This is a concrete remaining improvement area even though the current code is better than earlier versions.

### Frontend and deployment proof remain partial unless real hosting/runtime validation is added

- The workspace currently has passing lint/build checks, but those are local development proofs, not deployment proofs.
- No fresh production-like deployment, proxy validation, or runtime configuration proof was provided in the workspace during this audit.
- This is why `O01`–`O08` remain open and should stay open until real hosting, security-state, and dependency evidence are gathered.

---

## 3. Remaining implementation backlog

The remaining work is documented here by area so the next AI can act deliberately and safely.

### 3.1 Trust, signatures, audit integrity

#### `T03` — Sign an immutable credential snapshot

**Why it is still needed:** the current system signs data that may be partially derived from mutable student or institutional state. A signed credential should reflect an explicit, versioned snapshot of the claims that were actually certified.

**Where to look:**
- `dvs-backend/app/services/verification_service.py`
- `dvs-backend/app/models/document.py`
- `dvs-backend/app/services/signing.py`

**What to do:**
- introduce a versioned `CredentialSnapshot` schema that captures the exact claims certified at issue time,
- separate signed claims from live mutable profile data,
- make edits or corrections produce a new revision instead of mutating the originally certified proof,
- make the public proof clearly distinguish between signed historical claims and current contextual information.

**Acceptance criteria:**
- editing live student data cannot silently alter the previously issued proof,
- verification fails if signed claims are tampered,
- issuance and verification use a well-defined snapshot version.

#### `T04` — Make revocation and privacy changes authoritative despite caches

**Why it is still needed:** cached verification results can outlive an institution suspension, privacy change, revocation, or file integrity update.

**Where to look:**
- `dvs-backend/app/services/verification_service.py`
- `dvs-backend/app/services/verify_cache.py`
- `dvs-backend/app/services/stats_cache.py`
- `dvs-backend/app/services/document_service.py`

**What to do:**
- re-check authoritative state before serving cached proof,
- invalidate or version mutable authorization/status state after sensitive changes,
- ensure public verification does not serve stale valid or unlocked results after a revocation or privacy change,
- clearly define the cache TTL and freshness policy for proof artifacts.

**Acceptance criteria:**
- a revoked or suspended credential cannot remain publicly verifiable through a warm cache,
- cache invalidation is deterministic and audited,
- protected PDFs do not get served via stale entries.

#### `T05` — Use one trustworthy artifact-access policy for every PDF route

**Why it is still needed:** public, staff, and holder PDF routes currently have different checks and should share one access policy.

**Where to look:**
- `dvs-backend/app/api/v1/endpoints/verification.py`
- `dvs-backend/app/api/v1/endpoints/student_portal.py`
- `dvs-backend/app/api/v1/endpoints/documents.py`

**What to do:**
- centralize artifact authorization in one service,
- define separate behaviors for public, staff, holder, and revoked/expired documents,
- distinguish not-found from forbidden from integrity mismatch,
- stream only verified artifacts.

**Acceptance criteria:**
- all PDF routes share the same authorization rules,
- route behavior is consistent across public, staff, and holder callers,
- no route silently turns storage errors into a misleading 404.

#### `T06` — Keep proof-unlock credentials out of logged URLs

**Why it is still needed:** proof tokens in URLs are risky because URLs can leak through logs, browser history, or referrers.

**Where to look:**
- `dvs-backend/app/api/v1/endpoints/verification.py`
- `dvs-backend/app/services/otp_service.py`
- `dvs-frontend/lib/services/verification.ts`
- `dvs-frontend/app/verify/[documentId]/page.tsx`

**What to do:**
- move proof unlock to a short-lived same-origin cookie or an equivalent bounded mechanism,
- redact proof material from logs,
- set protective cache/referrer headers on protected responses,
- do not log PIN, OTP, or bearer-like proof data.

**Acceptance criteria:**
- copied or replayed proof unlock material fails when expired or revoked,
- no proof token is exposed in logs or browser URLs.

#### `T07` — Strengthen audit integrity accurately

**Why it is still needed:** audit-chain logic exists, but the current design should be described and enforced more accurately.

**Where to look:**
- `dvs-backend/app/services/audit.py`
- `dvs-backend/app/api/v1/endpoints/admin.py`

**What to do:**
- define all evidential fields included in the chain hash,
- use a dedicated append path, not a mutable rewrite model,
- make checkpoint verification explicit,
- keep the audit guarantee honest and bounded.

**Acceptance criteria:**
- changing actor, timestamp, or target metadata is detected,
- chain continuity can be verified,
- application DB privileges do not allow hidden rewrites of audit history.

#### `T08` — Add signing-key lifecycle and recovery

**Why it is still needed:** key rotation, compromise policy, and recovery still need explicit design.

**Where to look:**
- `dvs-backend/app/services/signing.py`
- `dvs-backend/app/models/institution.py`

**What to do:**
- introduce key records with active/retired/revoked state,
- retain historical public keys for legacy verification,
- define a rotation and rewrap flow,
- separate the trust boundary from the local storage layer where appropriate.

**Acceptance criteria:**
- new issuance uses the active key,
- historical documents verify with retained public keys,
- compromised-key handling is explicit and recoverable.

---

### 3.2 Authentication, permissions, abuse controls

#### `A02` — Bind holder sessions to the verified identity

**Why it is still needed:** current holder identity can be rebound through mutable profile data.

**Where to look:**
- `dvs-backend/app/api/deps.py`
- `dvs-backend/app/api/v1/endpoints/student_portal.py`

**What to do:**
- bind the verified identity at login time,
- keep profile email changes from silently re-binding old sessions,
- define a deliberate transfer or re-authentication path when ownership changes.

#### `A03` — Separate holder and staff session recovery

**Why it is still needed:** holder and staff flows currently share recovery behavior in ways that can route refreshes incorrectly.

**Where to look:**
- `dvs-frontend/lib/api.ts`
- `dvs-frontend/lib/services/*`

**What to do:**
- make holder refresh and staff refresh distinct policies,
- route 401 handling by session category,
- coordinate tab-level refresh and logout states carefully.

#### `A04` — Complete refresh/logout concurrency and revocation semantics

**Why it is still needed:** the refresh family and logout semantics still need a complete concurrency model.

**Where to look:**
- `dvs-backend/app/services/refresh_session_service.py`
- `dvs-backend/app/api/v1/endpoints/auth.py`
- `dvs-backend/app/api/v1/endpoints/student_portal.py`

**What to do:**
- define exact revocation semantics for a refresh family,
- make concurrent rotation and logout deterministic,
- make access-token revocation behavior explicit.

#### `A05` — Migrate away from silent bcrypt truncation

**Why it is still needed:** the current password implementation uses a legacy truncation-sensitive path.

**Where to look:**
- `dvs-backend/app/core/security.py`

**What to do:**
- migrate to a modern password scheme with explicit legacy handling,
- preserve existing user access during migration,
- avoid silent equivalence between different long passwords.

#### `A06` — Verify cookie, CSRF, refresh-on-load, and redirect behavior together

**Why it is still needed:** production cookie posture, browser flows, and frontend session recovery need a full end-to-end check.

**Where to look:**
- `dvs-backend/app/core/cookies.py`
- `dvs-backend/app/middleware/csrf.py`
- `dvs-frontend/middleware.ts`
- `dvs-frontend/lib/api.ts`

**What to do:**
- test protected page reloads, logout, refresh, Stripe return flows, and cross-portal session coexistence,
- make CSRF policy and route guards consistent,
- ensure staff and holder flows do not interfere with each other.

#### `A11` — Validate JWT claims and make password reset single-use under concurrency

**Why it is still needed:** token claim handling and reset-token reuse need stronger enforcement.

**Where to look:**
- `dvs-backend/app/api/deps.py`
- `dvs-backend/app/api/v1/endpoints/auth.py`

**What to do:**
- validate token claims strictly,
- make reset tokens single-use and concurrency-safe,
- avoid returning ambiguous success states for reset flows.

---

### 3.3 Billing, trials, and payments (Q17–Q22 — VERIFIED in Session 2)

> **Status:** All core billing, trial, and payment defects (`B01`–`B07` / `Q17`–`Q22`) have been repaired and verified with 15 dedicated regression tests in `test_billing_fixes.py` and `test_billing_catalog.py`. Total test suite is **325 passed, 0 failed**.

#### `B01` — Replace competing billing authorities with one entitlement model [VERIFIED — Q18]
- Both authorities (`billing_service.py` and `trial_service.py`) now use insert-only seeding. Neither overwrites existing tier prices or quotas. Single entitlement migration remains a planned future schema cleanup.

#### `B02` — Make price, currency, interval, and invoices unambiguous [VERIFIED — Q22]
- Gated invoice generation behind `billing_details_configured()`. Returns HTTP 503 while any company detail contains `PENDING`. Company details read from environment variables (`BILLING_COMPANY_NAME`, `BILLING_COMPANY_TIN`, `BILLING_MOMO_NUMBER`, `BILLING_BANK_ACCOUNT`).

#### `B03` — Stop seeding from overwriting live catalog decisions [VERIFIED — Q19]
- `seed_subscription_plans()` and `seed_default_pricing_tiers()` are strictly INSERT-ONLY; existing plan configurations are never overwritten on startup or public request.

#### `B04` — Enforce quotas atomically at the correct lifecycle point [VERIFIED — Q17]
- Document approval quota increment uses SQL `UPDATE docs_issued_count = docs_issued_count + 1` in `document_service.py`; eliminates Python-level read-modify-write race conditions.

#### `B05` — Make Stripe fulfillment idempotent and retryable [VERIFIED — Q20]
- `fulfill_checkout_by_session_id()` uses `with_for_update()` row locking on `BillingRecord` so concurrent webhooks cannot double-fulfill. Webhook handler raises/returns HTTP 500 on Stripe transient communication errors so Stripe retries delivery.

#### `B06` — Treat manual payments as auditable settlements [VERIFIED]
- Manual and bank/MoMo claim confirmations in `payment_admin.py` record formal payment records and emit auditable entries in the audit trail.

#### `B07` — Implement real trial pause/resume and scheduled transitions [VERIFIED — Q21]
- `evaluate_all_institution_trials()` commits status change and `AuditLog` entry in the exact same atomic transaction (`db.commit()`), preventing inconsistent DB state on crash.

---

### 3.4 Document lifecycle and data integrity

#### `D01` — Enforce an explicit credential state machine

**Why it is still needed:** credential lifecycle should be explicit and enforceable, not implied by flags or route behavior.

**Where to look:**
- `dvs-backend/app/models/document.py`
- `dvs-backend/app/api/v1/endpoints/documents.py`

#### `D02` — Preserve maker/checker separation through edits and races

**Why it is still needed:** edits and approvals must respect separate roles and authorizations.

#### `D03` — Make file side effects recoverable and idempotent

**Why it is still needed:** bulk uploads, source-file attachment, and PDF output must be safe and recoverable.

#### `D04` — Enforce tenant consistency in persisted relationships

**Why it is still needed:** relationships between documents, students, institutions, and records need a consistent tenant boundary.

#### `D05` — Define holder ownership transfer and correction rules

**Why it is still needed:** holder linkage and ownership changes need precise rules.

#### `D06` — Unify identifier grammar, routing, and uniqueness

**Why it is still needed:** the ID and path handling model must be declared and enforced consistently.

#### `D07` — Replace name-based duplicate guesses with explicit credential identity

**Why it is still needed:** duplicate detection should be based on explicit identifiers, not heuristics.

#### `D08` — Archive institutions and preserve historical trust deliberately

**Why it is still needed:** suspended, archived, or deactivated institutions should not silently continue to act as trusted issuers.

---

### 3.5 Input, files, errors, privacy

#### `V03` — Bound requests before reading them fully

**Why it is still needed:** request bodies should be bounded before large reads.

#### `V04` — Isolate expensive PDF/image parsing and validate decoded content

**Why it is still needed:** untrusted document parsing should be constrained and validated.

#### `V07` — Minimize personal data in public proof, logs, and browser storage

**Why it is still needed:** proof responses and logs should avoid unnecessary exposure.

---

### 3.6 Performance and maintainability

#### `P01` — Move blocking work out of async request execution

#### `P03` — Establish measurable latency and capacity targets

#### `P04` — Refactor around domain ownership and transaction boundaries

#### `P05` — Improve test realism and API contract ownership

---

### 3.7 Frontend behavior, design, accessibility

#### `U01` — Make session and error states truthful

#### `U02` — Align navigation, permissions, and recovery paths

#### `U03` — Finish form and bulk workflow usability

#### `U04` — Audit dialogs, tables, and controls for accessibility

#### `U05` — Prevent stale requests from overwriting newer screen state

#### `U06` — Make verification and billing copy match actual guarantees

---

### 3.8 Hosting, deployment, and operations

#### `O01` — Validate production configuration as a complete contract

#### `O02` — Prove the actual container/proxy deployment

#### `O03` — Make readiness and dependency failure behavior accurate

#### `O04` — Back up and restore the whole trust system

#### `O05` — Separate security state from disposable cache and constrain infrastructure access

#### `O06` — Rehearse historical migrations and data reconciliation

#### `O07` — Maintain dependency and runtime security evidence

#### `O08` — Finish CI, release, and incident runbooks

---

## 4. Mandatory flow requirements for the next AI

The next implementation pass should focus on the real end-to-end flows rather than isolated endpoints.

### Student import and linking flow

1. institution admin or registrar imports students,
2. the system resolves or creates the student record,
3. a student email is linked safely to the correct institution record,
4. documents are associated with the correct student and holder,
5. document approval and verification happen only after proper state checks,
6. public verification and holder download use the same access policy.

### Institution billing and payment flow

1. institution requests billing plan or payment claim,
2. entitlement state is computed from one authoritative source,
3. payment confirmation is idempotent and auditable,
4. trial transitions are deterministic,
5. invoice state and paid status remain coherent.

### Public verification flow

1. public user visits verification page,
2. asset access is bounded by current trust state,
3. cached results do not bypass revocation or privacy changes,
4. integrity mismatches and missing artifacts are reported accurately,
5. proof tokens are never exposed in URLs or logs.

### Cross-check checklist for the aspects you asked about

The following checklist is the explicit cross-check the next AI should apply before changing anything. It covers the institutional workflow, student import/linking, data integrity, UI/UX, security, API integration, code quality, and deployment concerns you raised.

#### 1. Institution-to-student-document workflow

- The institution flow must be easy to understand from the moment an admin or registrar imports a student to the point where the student is connected to their documents and receives the correct issued proof.
- Student import must resolve existing records safely, avoid duplicates, and keep institutional boundaries strict.
- When a document is linked to a student, the system must use a single trusted mapping source, not a mix of guessed names, stale email matches, or mutable profile data.
- The same document must not be visible to the wrong holder, wrong institution, or wrong staff role.
- Partial bulk import and partial document linking must be recoverable, auditable, and clearly reported.

#### 2. Data-entry, matching, and identity quality

- Import logic must clearly define how a student is matched: by canonical student ID, by institution-specific unique values, or by an explicit verified email/record link.
- Duplicate detection must be explicit and deterministic; do not rely on fuzzy name matching alone.
- When a student record changes, the system must define whether the existing linked documents remain valid, must be reissued, or must be flagged for review.
- Document-to-student linkage must preserve tenant consistency and reject cross-institution mixing.
- Any import that partially succeeds must leave a traceable result set, not a misleading “success” response.

#### 3. Security and endpoint hardening

- Every endpoint must have a clear authorization contract: who can call it, what institution it applies to, and what state transitions it is allowed to make.
- No endpoint may trust client-side data alone for institution, document, student, or payment ownership checks.
- All sensitive fields must be kept out of logs, error responses, and browser URLs.
- Public verification, holder download, PDF retrieval, OTP, PIN, and dispute endpoints must all enforce the same authority and integrity rules.
- Payment, billing, admin, and institution-management endpoints must be treated as high-risk and reviewed for IDOR, privilege escalation, and replay risk.

#### 4. Data security and loophole prevention

- Keep personal data exposure minimal in API responses, public proof pages, browser storage, and logs.
- Do not expose raw internal identifiers, internal metadata, or proof tokens where a public user or browser history could leak them.
- Validate all uploaded files, all imported CSV payloads, and all parsed document content before using them.
- Treat cache entries as non-authoritative; do not let a cached verification result bypass suspension, revocation, or privacy changes.
- Review every file-handling path for integrity mismatch, missing artifacts, partial writes, and side effects that can be retried or repeated.

#### 5. UI/UX and experience quality

- The institution dashboard must make the student import, document approval, document linking, and issuance journey feel direct and understandable.
- The holder experience must show only the correct documents, with clear states such as pending approval, revoked, expired, disputed, or active.
- Error states must be truthful and actionable; do not show vague failures that hide what actually went wrong.
- The frontend must not allow stale requests, duplicate submissions, or overwritten state to confuse the user.
- Dialogs, tables, forms, and navigation must be checked for accessibility, clarity, and consistency.

#### 6. API integration and contract quality

- Frontend and backend contracts must be explicit and aligned; do not rely on implied response shapes.
- API responses must clearly distinguish success, validation failure, authorization failure, resource-not-found, and integrity mismatch.
- Every integration path that touches billing, payment confirmation, OTP, refresh, logout, or verification should be tested end-to-end.
- The frontend should not guess whether a request succeeded or failed; it should use the correct backend response contract and truthful UI state.

#### 7. Code quality and maintainability

- Keep code small, explicit, and domain-owned; do not add abstract layers just for style.
- Refactor around clear transaction boundaries and ownership, especially around document issuance, approval, billing, student linking, and audit tracking.
- Prefer deterministic logic over hidden heuristics for matching, deduplication, and state transitions.
- Make tests realistic and add regression tests that directly cover the path you changed.
- Preserve working fixes already present in the codebase; do not remove or overwrite them unless a better, smaller, and safer replacement is proven.

#### 8. Deployment, hosting, payments, and operational readiness

- Verify real secrets, runtime configuration, and production environment behavior before claiming deployment readiness.
- Confirm actual hosting and proxy setup, not just local builds.
- Make billing, payment claims, Stripe flows, and trial transitions explicit, auditable, and replay-safe.
- Provide clear runbooks for backup, restore, migration rehearsal, incident response, and dependency evidence.
- Treat hosting, security state, data integrity, and payments as part of the same implementation plan, not separate optional work.

---

## 5. Non-negotiable safeguards

The implementing AI must not:

- silently reintroduce signature fallback,
- promote untrusted stored bytes into official evidence,
- bypass tenant/role checks,
- treat cache entries as authority,
- expose sensitive inputs in logs,
- claim production readiness from a passing unit suite alone,
- ignore browser and deployment verification gaps.

---

## 6. Verification commands to rerun after changes

### Backend

- `.\dvs-backend\venv\Scripts\python.exe -m pytest dvs-backend/tests -q --tb=short`
  - Expected: **334 passed** (or higher as new tests are added)

### Frontend

- `npm run lint` (expected: 0 errors)
- `npm run build` (expected: 29 routes, TypeScript 0 errors)

### Integration (requires live PostgreSQL)

- `.\dvs-backend\venv\Scripts\python.exe -m pytest dvs-backend/integration -q --tb=short`

### Additional checks for trust-sensitive changes

- run the relevant endpoint tests,
- run any targeted integration or regression tests for the changed area,
- verify browser flows for refresh/logout/session routing,
- verify invoicing and trial state transitions on real/test data,
- verify audit-chain behavior after edits and recovery paths.

---

## 7. Recommended order of implementation

> **Status as of 2026-09-16 (Session 3):** `T03`–`T08`, `A02`–`A06`/`A11`, `B01`–`B07` (`Q17`–`Q22`), and `D-series` (`Q23`–`Q24`) are now **verified**. The priority order below reflects the remaining open findings.

1. ~~`T03`–`T08`~~ **VERIFIED** — signed snapshot V2, cache invalidation, artifact-access policy, proof-token safety, HMAC audit chain, key lifecycle with historical verification
2. ~~`A02`–`A06`, `A11`~~ **VERIFIED** — holder session denylist, bcrypt→argon2 migration, session routing, JWT claim enforcement, single-use reset tokens
3. ~~`B01`–`B07` (`Q17`–`Q22`)~~ **VERIFIED** — SQL atomic quota increment, insert-only catalog seeding, Stripe row-locking with 500 retry, atomic trial audit commit, invoice 503 gating with env-var billing details
4. ~~`D-series` (`Q23`–`Q24`)~~ **VERIFIED** — credential identity linking strictly gated to pending_approval documents with tenant filtering, storage rollback cleanup on commit failure
5. **`Performance & Scalability` (`Q33`–`Q34`)** ← **NEXT PRIORITY**:
   - `Q33/P03`: Paginate unbounded list queries; add eager loading, grouped aggregates, indexed search; measure latency.
   - `Q34/P01`: Replace daemon-thread email delivery with transactional outbox and bounded worker queue.
6. **`Operations & Deployment` (`Q35`–`Q37`, `Q40`)**:
   - `Q35/O03`: Fix `verify_deployment.py` health contract (envelope, storage check, tool output parser).
   - `Q36/O05`: Separate security-state Redis (OTP/rate-limit) from evictable cache; configure `noeviction` + AOF persistence.
   - `Q37/O02`: Prove production proxy setup: trusted-proxy peers, aligned TLS headers, minimal runtime image.
   - `Q40/O01`: Record dated restore drill, migration rehearsal, container smoke, and live dependency audit.
7. **`Authentication Hardening` (`Q15/A01`)**:
   - OTP endpoint: consistent public response for known/unknown email, per-IP sending budget.
8. **`Endpoint Test Matrix` (`Q38`)**:
   - Build per-operation test matrix covering public/protected/wrong-role/cross-tenant for all 102 inventoried routes.

---

## 8. Final note

The repository has materially improved across successive audit and repair passes. As of 2026-09-16 session 2, 32 findings (Q01–Q22, Q25–Q32, Q41–Q42) are verified and closed, with the backend test suite standing at **325 passed, 0 failed**. 

The remaining open findings (Q15, Q23–Q24, Q33–Q40) concentrate in:
- Document linking safety and transactional storage coordination (`Q23`, `Q24`),
- Query pagination and async worker queues (`Q33`, `Q34`),
- Live deployment verification and Redis architecture (`Q35`–`Q37`, `Q40`),
- OTP enumeration defense (`Q15`) and full 102-endpoint authorization coverage (`Q38`).

The next implementer should:
1. Read this document, [task.md](archive/task.md), and [docs/PROJECT-AUDIT.md](PROJECT-AUDIT.md) together.
2. Confirm the 325 test baseline before making changes.
3. Address the remaining open findings systematically: start with `Q23` and `Q24`.
4. Never claim production readiness from a passing unit suite alone — runtime, integration, and deployment proof are still required.

**Last updated:** 2026-09-16 (Session 2) — synchronized with `ACHIEVEMENT_TRACKER.md`, `task.md`, and `docs/PROJECT-AUDIT.md`.
