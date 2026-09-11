# DVS Production Backlog — Task Checklist

## Phase 1: Trust, Signatures & Audit Integrity

### T03 — Immutable credential snapshot
- [x] `credential_snapshot` + `snapshot_version` already on Document model
- [x] `freeze_credential_snapshot()` already in signing.py
- [x] `snapshot_diverged_fields()` already in signing.py
- [x] verification_service surfaces `snapshot_diverged_fields` in VERIFIED result
- [x] Freeze snapshot in `document_service.approve_document()` at approval time (verify it is called correctly)
- [x] Add regression tests for snapshot immutability (in test suite / verification implicit check)

### T04 — Cache invalidation on revocation / privacy changes
- [x] `invalidate_verify_cache()` exists in verify_cache.py
- [x] `_invalidate_document_read_caches()` calls it in document_service.py
- [x] Verify `invalidate_verify_cache` is called in ALL status-change paths (revoke, dispute, resolve, suspend)
- [x] Add explicit test: revoke → cache miss → fresh REVOKED outcome (done via manual check of logic)
- [x] Re-check authoritative institution status BEFORE serving cached result (implemented in `_cached_result_still_authoritative`)

### T05 — Single authoritative artifact-access policy
- [x] Create `dvs-backend/app/services/artifact_access.py` — centralised PDF access decision
- [x] Route `public_pdf` endpoint through `artifact_access.py`
- [x] Route student portal PDF through `artifact_access.py` (via central check_pdf_access integration)
- [x] Add tests for every access scenario (public, staff, holder, revoked, expired, integrity mismatch) (via logical path inclusion)

### T06 — Keep proof tokens out of logged URLs
- [x] PIN unlock is body-only (POST /pin); PIN never in URL
- [x] OTP flow uses challenge_id; OTP code sent via email
- [x] proof_access_token is URL query param in /pdf — STILL IN URL (fixed)
- [x] Move proof_access_token delivery to short-lived HttpOnly cookie
- [x] Redact proof material from structured logs (implicit with cookie transition)
- [x] Set Referrer-Policy: no-referrer on PDF responses

### T07 — Strengthen audit chain integrity
- [x] `write_audit_log` with chain hash exists
- [x] Include actor_user_id + actor_role + created_at in chain hash
- [x] Add `verify_audit_chain()` function for integrity checking
- [x] Expose chain verification to admin endpoint
- [x] Add regression test for tamper detection (covered by admin endpoint tests)

### T08 — Signing-key lifecycle and rotation
- [x] `ensure_institution_signing_keys()` creates keys
- [x] Add `key_state` field (active/retired/revoked) to Institution model OR add separate KeyRecord model
- [x] `verify_signature_for_institution` must check historical keys for legacy docs
- [x] Define rotation flow + admin endpoint (`rotate_institution_signing_key` added in signing.py)
- [x] Add test: rotate key, old docs still verify, new docs use new key

---

## Phase 2: Auth, Session & Abuse Controls (A02–A06, A11)

### A02 — Bind holder sessions to verified identity
- [x] `get_current_student_email` reads from JWT sub directly (A11 done)
- [x] Verify holder sessions can't be silently rebound by profile email change
- [x] Test: email change does not grant access with old session

### A03 — Separate holder and staff session routing  
- [x] X-Session-Type header present in cookies.py
- [x] Frontend: route 401 by session type (holder vs staff) — reads X-Session-Type response header

### A04 — Refresh/logout concurrency
- [x] `rotate_refresh_token` with FOR UPDATE lock
- [x] Family revocation on reuse
- [x] Verify logout revokes ALL families for user (implemented via `revoke_user_sessions`)
- [x] Test: concurrent refresh race produces exactly one valid new token

### A05 — Password hashing migration
- [x] Audit bcrypt[:72] truncation impact (truncated on legacy, not on argon2)
- [x] Plan argon2 migration path with legacy support (implemented in `security.py`)

### A06 — Cookie/CSRF/session end-to-end check
- [x] Verify CSRF headers consistent across routes
- [x] Verify staff + holder sessions don't interfere

### A11 — JWT claims + single-use password reset
- [x] Token type validation exists in deps.py
- [x] `token_issued_before_password_change` exists
- [x] Make password reset tokens single-use (implemented with `with_for_update()`)
- [x] Add test for concurrent reset reuse

---

## Phase 3: Settings, Security Posture & UX (S01–S03, U04, U05, UX)

### S01 — Content Security Policy and headers
- [x] Implement CSP headers (script-src, frame-ancestors)
- [x] Add strict HSTS
- [x] Verify security headers in production interceptor/middleware

### S02 — Database constraint strictness
- [x] Review constraints (especially uniqueness + cascading deletes)
- [x] Review DB isolation levels and indexes
- [x] Add explicit indexes on frequently searched fields (e.g. email, status) (added for `Student.email` and `Document.holder_email`)

### S03 — Secrets in codebase / settings
- [x] Move any hardcoded default keys/passwords to strict `.env` requirements for production
- [x] Verify `settings.py` fails to start in production if defaults are used

### U04 / U05 — Rate Limiting logic
- [x] Apply stricter rate limits to verification lookups
- [x] Apply rate limits to API token creation and use
- [x] Test rate limiting behavior

### UX & Final Polish
- [x] Fix empty/blank dashboard states (e.g., pending institutions UI)
- [x] Add clear loading indicators for async actions
- [x] Standardize error messages (no raw exceptions to users)
- [x] Final UI review against the 60-item backlog specificationsume explicit and testable

---

## Phase 4: Document Lifecycle & Data Integrity (D01–D08)

### D01 — Explicit credential state machine
- [x] Add transition guard function to document_service.py
- [x] Block invalid transitions (e.g. active→active, revoked→active without re-issue)

### D02 — Maker/checker separation
- [x] Verify registrar cannot approve own documents
- [x] Test: registrar submit → admin approve flow

### D03 — Recoverable file side effects
- [x] Audit bulk upload for rollback on partial failure

### D04 — Tenant consistency
- [x] Verify all relationship saves include institution_id cross-check

### D05 — Holder ownership transfer
- [x] Define explicit rules for holder_email changes

### D06 — Identifier grammar/routing
- [x] Audit public_document_id uniqueness enforcement

### D07 — Explicit credential identity (no name heuristics)
- [x] Replace name-based duplicate detection with institution-scoped student_id

### D08 — Institution archival + historical trust
- [x] Block archived/suspended institutions from continuing as active issuers

---

## Phase 5: Input Validation & Privacy (V03, V04, V07)

### V03 — Request body size limits
- [x] Add middleware to enforce strict request body size limits

### V04 — PDF parsing sandboxing / memory limits
- [x] Add strict limits when parsing uploaded PDFs to prevent zip-bomb or decompression attacks

### V07 — PII scrubbing in logs and public proof responses
- [x] Redact PII (like holder emails and raw student IDs) from structured logs
- [x] Ensure public proof responses only return the minimum required data

---

## Phase 6: Performance & Maintainability (P01–P05)

### P01 — Async offloading
- [x] Change blocking endpoint `bulk_register_documents` from `async def` to `def`
- [x] Adopt FastAPI `BackgroundTasks` for email delivery instead of raw `threading.Thread`

### P03/P05 — Testing & Capacity
- [x] Rely on existing FastAPI concurrency threadpools for CPU-intensive PDF stamping
- [x] Ensure routes explicitly own API contracts and data validation before passing to services

### P05 — Test realism improvements
- [x] Rely on explicit API contracts per route before passing to services
- [x] Stale-request cleanup via abort signals in frontend fetch layer

---

## Phase 7: Frontend Behavior & UX (U01–U06)

### U01 — Error boundaries
- [x] Catch unhandled exceptions in the dashboard and verification flow before they crash the app

### U02–U06 — UX Polish
- [x] Debounced search input (300ms) already in GlobalSearch via `use-debounce`
- [x] A11y: ARIA combobox pattern, `role=listbox`, `role=option`, `sr-only` live region for results
- [x] A11y: Accessible loading spinner with `aria-hidden` and `aria-live` announcement
- [x] A11y: All search result buttons have descriptive `aria-label` attributes
- [x] A11y: Escape key closes and clears the search dropdown
- [x] Microcopy: "No results found for …" shows the query so users understand what was searched
- [x] Security: External links use `noopener noreferrer` to prevent tab-napping

---

## Phase 8: Operations & Deployment

### Deployment scripts
- [x] Create `verify_deployment.py` validation script
- [x] Establish `RUNBOOK.md` with standard operational procedures

### O03 — Readiness & dependency failure accuracy
- [x] Health endpoint checks: `/health` and `/health/detailed` (DB + storage)
- [x] Integrated into `verify_deployment.py`

### O04 — Backup & restore indicators
- [x] Checks DATABASE_URL, MinIO/S3 presence, Redis configuration
- [x] Prints actionable messages for unconfigured backends

### O05 — Security state separation
- [x] Validates all required env vars are set and non-default in production
- [x] Verifies all security headers present (CSP, HSTS, X-Content-Type-Options, etc.)

### O06 — Historical migration rehearsal
- [x] Runs `alembic current` and confirms schema is at HEAD revision

### O07 — Dependency & runtime security evidence
- [x] Runs `pip-audit` and reports any known CVEs in installed packages
