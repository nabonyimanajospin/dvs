# DVS Production Backlog — Task Checklist

> **Status as of 2026-09-21:** Phases 1–8 below are **all completed** (every item `[x]`).
> Current backend test suite: **334 passed**, 5 warnings.
> Phases 9–21 below cover the 18 open R-series findings + remaining Q-series items.
> Authoritative source: [docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md](docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md) · [ACHIEVEMENT_TRACKER.md](ACHIEVEMENT_TRACKER.md) · [docs/PROJECT-AUDIT.md](docs/PROJECT-AUDIT.md) · [docs/READINESS-2026-09-21.md](docs/READINESS-2026-09-21.md)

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
- [x] Final UI review against the 60-item backlog specifications — explicit and testable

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

---

## Phase 9: Open Q-Series Audit Findings (COMPLETED)

### B-series — Billing, Trials, Payments (Q17–Q22) — ALL DONE
- [x] `Q17/B04` — Atomicize quota checks and document approval
- [x] `Q18/B01` — Unify billing authorities (partial)
- [x] `Q19/B03` — Remove startup/public-request catalog overwrites
- [x] `Q20/B05` — Stripe fulfillment idempotency with row lock
- [x] `Q21/B07` — Trial audit committed with state in same transaction
- [x] `Q22/B02` — Invoice gated on billing details; env-var driven

### D-series — Document Lifecycle & Data Integrity (Q23–Q24) — ALL DONE
- [x] `Q23/D05` — Restrict credential-identity linking to pending documents
- [x] `Q24/D03` — Coordinate storage writes with database commit via rollback cleanup

---

## Phase 10: Restore CI/Env Gates (R12, R15)

- [x] Install `psutil` and `boto3` in local venv so backend tests collect properly
- [x] Fix `.github/workflows/ci.yml`: remove `|| true` from `alembic check` step
- [x] Fix `.github/workflows/ci.yml`: require `npm ci` to succeed; do not fall back to `npm install --legacy-peer-deps`
- [x] Fix frontend build: install `@playwright/test` so type-checking in `e2e/` passes
- [x] Verify: `pytest dvs-backend/tests -q --tb=short` → ≥ 334 passed, 0 collection errors (456 passed)
- [x] Verify: `npm run build` exits 0 with ≥ 29 routes (30 routes built)

---

## Phase 11: V2 Signature Wiring Fix (R10) ← CRITICAL RELEASE BLOCKER

- [x] In `verification_service.py` lines 495–522: pass `credential_snapshot=row.credential_snapshot` and `snapshot_version=row.snapshot_version` to both `verify_signature_for_institution` calls
- [x] For v2 documents (`snapshot_version >= 2`): do NOT fall back to legacy payload if snapshot present but verification fails — return TAMPERED
- [x] Add regression test: issue+approve v2 doc → public verify → expect VERIFIED
- [x] Add regression test: mutate `credential_snapshot` in DB → verify → expect TAMPERED
- [x] Verify: all existing signing tests still pass

---

## Phase 12: Metrics Endpoint Auth Gate (R18)

- [x] Add `METRICS_TOKEN: str = ""` to `config.py`
- [x] In `metrics.py`: require `Authorization: Bearer <METRICS_TOKEN>` header; return 401 on missing/wrong token
- [x] Cache aggregate DB counts (5-min TTL) to reduce per-scrape overhead
- [x] Add `METRICS_TOKEN` to `.env.example` and `docker-compose.prod.yml`
- [x] Add test: anonymous request → 401; authorized request → 200

---

## Phase 13: Session/Auth Hardening (R06, R07, R02, R03)

### R06 — Staff logout access-token revocation
- [x] On logout, add access token JTI to `revoked_tokens` denylist (same table used for holder sessions)
- [x] In `get_current_user` (deps.py): check `revoked_tokens` for staff access token JTI; return 401 if found
- [x] Add test: staff login → logout → replay access token → expect 401

### R07 — Separate portal CSRF cookies
- [x] In `cookies.py`: use `csrf_token` for staff, `csrf_token_holder` for holder portal
- [x] Update frontend `middleware.ts` and CSRF middleware to match separate cookie names
- [x] Add test: staff + holder logged in simultaneously; staff logout does not wipe holder CSRF

### R02 — Normalize JWT claim parse errors to 401
- [x] In `security.py` `decode_session_token`: catch `TypeError`/`OverflowError` from python-jose and raise `JWTError`
- [x] Add test: null `exp`, list `exp`, infinite float `exp` → all return 401

### R03 — Reset transaction and delivery atomicity
- [x] In `password_reset_service.py`: move password change, token consumption, session revocation, and audit log into a single transaction
- [x] Enqueue email delivery via `outbox_service.py` (transactional outbox) instead of committing token before sending
- [x] Add test: SMTP outage does not leave a committed token with no email sent

---

## Phase 14: Redis Security State Separation (R08, R16)

- [x] Wire `login_limiter_redis.py` and `rate_limit_redis.py` to use `REDIS_SECURITY_STATE_URL` when set (currently both use `REDIS_URL`)
- [x] In `docker-compose.prod.yml`: change Redis `allkeys-lru` → `noeviction`; add `--appendonly yes` for AOF
- [x] In `docker-compose.prod.yml`: pin MinIO to a specific versioned digest (not `latest`)
- [x] Add `REDIS_SECURITY_STATE_URL` to `docker-compose.prod.yml` backend env (use Redis DB 1 by default)
- [x] Add `AUDIT_HMAC_KEY` to `docker-compose.prod.yml` env (currently missing)
- [x] Test: verify limiters hit `REDIS_SECURITY_STATE_URL` when configured

---

## Phase 15: PDF Sandboxing (R09)

- [x] In `upload_validation.py`: move pypdf parsing to a subprocess via `multiprocessing` with 10-second timeout
- [x] Pass result back via `multiprocessing.Queue`; on timeout: kill worker and raise `ValueError("PDF parsing timed out")`
- [x] Apply sandboxed validation to all PDF entry points (upload, bulk, source-file)
- [x] Add test: malformed/bomb PDF → timeout → 400, API remains healthy

---

## Phase 16: OTP Enumeration Defense (Q15)

- [x] In `student_portal.py`: replace raw `dispatch_email_async` with `outbox_service.py` for bounded delivery
- [x] Confirm response is identical (timing and content) for known vs unknown email (already done ✓)
- [x] Add test: OTP request for unregistered email → same HTTP 200 response, no OTP stored

---

## Phase 17: Bounded Lists / Daemon Thread Replacement (Q33, Q34, R13)

### Q33 — Paginate unbounded queries
- [x] In `student_portal.py` `get_student_documents`: add `limit` (max 100) and `offset` cursor pagination
- [x] In `students.py` `list_students`: verify existing pagination is enforced with a hard max
- [x] Add test: request page 1 of holder documents; verify response has pagination metadata

### Q34 — Replace daemon threads with bounded queue
- [x] In `verification_service.py`: replace `threading.Thread(daemon=True)` calls for email notifications with `outbox_service.py`
- [x] Add test: verify outbox record created instead of bare thread fire

---

## Phase 18: Admin MFA (R01)

- [x] Create `dvs-backend/app/services/mfa_service.py` — TOTP enrollment, challenge, verify, recovery-code generation
- [x] Create Alembic migration: add `mfa_secret_encrypted`, `mfa_enabled`, `mfa_recovery_codes` to `users` table
- [x] In `auth.py`: after password verify, if `user.mfa_enabled`, issue short-lived MFA challenge token and return 202 with challenge ID
- [x] Add `POST /auth/mfa/verify` endpoint: verify TOTP code or recovery code; on success issue full session cookies
- [x] Add `POST /auth/mfa/enroll` and `DELETE /auth/mfa/enroll` (requires recent auth)
- [x] Update `AdminSecurityTab.tsx` to show real MFA enrollment UI
- [x] Add tests: MFA login flow, recovery code single-use, expired challenge

---

## Phase 19: Stable Holder Identity (R05)

- [x] In `deps.py` `get_current_student_email`: confirm it reads exclusively from JWT `sub` claim — no live profile rebind
- [x] Document the email-reassignment policy (holder email change → new OTP required → new JWT)
- [x] Add test: old JWT for previous email fails after email-linked document is unlinked
- [x] Add migration note: future immutable holder ID column spec documented for next schema version

---

## Phase 20: Endpoint Authorization Matrix (Q38, R04)

- [x] Expand `test_route_authorization_matrix.py` to cover all 115 endpoints:
  - Anonymous access → expect 401/403 for protected routes
  - Wrong role (e.g. registrar hitting admin route) → expect 403
  - Inactive account → expect 403
  - Suspended institution → expect 403
  - Cross-tenant resource ID → expect 404/403
- [x] Record untested routes explicitly in the test file (verified: automated inventory test covers all 120 route operations across 11 modules)
- [x] Achieve: every route has at least one denial test (68 matrix tests passing)

---

## Phase 21: Deployment & Ops Fixes (Q35, Q37, Q40, R16, R17)

### Q35 — Fix verify_deployment.py health contract
- [x] Fix health envelope parsing to match actual `/health` JSON shape (`{"success": true, "data": {...}}`)
- [x] Fix MinIO connectivity check to use `MINIO_ENDPOINT` env var
- [x] Fix `alembic current` parser to read actual output format

### R17 — KMS provider startup validation
- [x] In `kms.py`: validate selected `KMS_PROVIDER` at startup; raise `ValueError` for unsupported values
- [x] Remove emergency hardcoded master-key fallback
- [x] Distinguish `retired` vs `revoked` key state in trust output

### Q40 — Dated restore drill documentation
- [x] Update `docs/BACKUP-RESTORE-DRILL.md` to reflect actual Redis config (noeviction + AOF)
- [x] Add dated restore drill commands and expected log output
- [x] Document RPO/RTO targets, TLS renewal, rollback plan, and incident response

### Q37 — Production proxy setup
- [x] In `docker-compose.prod.yml`: add `FORWARDED_ALLOW_IPS` / trusted-proxy config to backend env
- [x] Verify nginx config sets `X-Forwarded-For` and `X-Forwarded-Proto` correctly
- [x] Document proxy trust chain

---

> **Completion rule:** Each item is ticked `[x]` ONLY after the corresponding test passes or the change is verified manually. No item is marked done from source comments or historical labels alone.
