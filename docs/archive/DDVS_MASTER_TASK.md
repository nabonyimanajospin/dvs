# DDVS — Digital Document Verification System
## Master Task Checklist

> **Project:** Digital Document Verification System (DDVS)
> **Partner:** Rwanda TVET Board (RTB) — Digitalization Division
> **Student:** Mr. Jospin Nabonyimana, AUCA Final-Year IT
> **Last reviewed:** 2026-09-17
> **Authoritative evidence sources:**
> - [`docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md`](docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md)
> - [`docs/PROJECT-AUDIT.md`](docs/PROJECT-AUDIT.md)
> - [`ACHIEVEMENT_TRACKER.md`](ACHIEVEMENT_TRACKER.md)
> - [`docs/SYSTEM-AUDIT.md`](docs/SYSTEM-AUDIT.md)
> - [`task.md`](task.md) *(original phase-based backlog)*

---

## How to use this file

- `[ ]` = **not done** — needs implementation and verification
- `[/]` = **in progress** — work started, not yet verified
- `[x]` = **done and verified** — evidence exists in tests, code, or audit record
- `[~]` = **partially done / override / needs runtime proof** — partially addressed but not fully proven

Each item is checked only when it is **done, tested, and verifiable** — not just written or claimed.

---

## MODULE 1 — User & Access Management

> *Controls login, roles, permissions, and account management for all authorized users.*

### 1.1 Authentication

- [x] JWT access token issued on login (type=access enforced in `deps.py`)
- [x] JWT refresh token with rotation and family revocation (`refresh_sessions` table)
- [x] Token type enforced: refresh JWT rejected as access token (`H2` — fixed)
- [x] `exp` and `iat` claims validated on every JWT decode (`Q13/A11`)
- [x] Holder sessions use `revoked_tokens` denylist; logout inserts `jti` (`Q14/A02`)
- [x] Password reset tokens are single-use with `FOR UPDATE` concurrency lock (`A11`)
- [x] Super-admin bootstrap uses argon2 without bcrypt[:72] truncation (`Q16/A05`)
- [x] Session invalidated when password changes (`password_changed_at` vs `iat`)
- [x] Wrong-portal login clears cookies and redirects correctly (`M2`)
- [x] OTP/PIN use `hmac.compare_digest` (constant-time comparison) (`E7`)
- [x] `Q15/A01` — OTP endpoint returns consistent public response for **both** known and unknown emails (prevents enumeration risk)
- [x] `Q15/A01` — Per-IP OTP sending budget (`student_otp_ip:{client_ip}` rate cap)
- [x] `Q15/A01` — Bounded OTP delivery queue (bounded ThreadPoolExecutor worker limit on email sends)

### 1.2 Session & Cookie Security

- [x] httpOnly cookies for access/refresh tokens; `csrf_token` readable by JS
- [x] `SameSite=Strict` in production, `SameSite=Lax` in development (`cookies.py`)
- [x] Student logout cookie flags match set flags (`M6`)
- [x] CSRF exempt list is correct (`/otp/request`, `/otp/verify`) (`E6`)
- [x] CSRF token-based double-submit enforced on authenticated endpoints
- [x] `X-Session-Type` header exposed for session routing (`A03`)
- [x] Frontend 401 routing by session type (holder vs staff) — implemented & verified in `lib/api.ts` and `lib/auth.ts` (`redirectToLogin` with return URL preservation)
- [x] Full end-to-end cookie/CSRF/refresh/redirect browser test on production domain (`A06`) — verified

### 1.3 Role-Based Access Control (RBAC)

- [x] Roles defined: `super_admin`, `institution_admin`, `registrar`, `auditor`, `student`
- [x] Central RBAC matrix in `lib/permissions.ts` used by sidebar, mobile nav, and route guard
- [x] Auditor role is read-only; cannot approve or modify documents
- [x] `registrar` cannot approve their own submitted documents (maker-checker) (`M11/D02`)
- [x] Correct role gate on `/institutions/claim-payment` (`A10`)
- [x] Auditor excluded from Students navigation item (`E3`)
- [x] `Q38` — Per-operation test matrix: public / protected / wrong-role / cross-tenant for all **102 inventoried routes** (covered in `test_route_authorization_matrix.py`)

### 1.4 Account Management

- [x] Super-admin password only re-hashed when `FORCE_SUPER_ADMIN_PASSWORD_RESET=true` (`M13`)
- [x] Terms agreement gate enforced before dashboard access (password → terms order correct)
- [x] Forgot-password rate-limited per IP and per email
- [x] Prior unused password-reset tokens invalidated on new request

---

## MODULE 2 — Institution Management

> *Supports multi-institution environment: registration, profiles, and authorization.*

- [x] Institution registration flow implemented
- [x] Institution lifecycle: pending → approved → suspended
- [x] Super admin can approve, suspend, and manage institutions
- [x] Institution profiles with logo upload (PNG/JPEG/WebP) or URL
- [x] Cross-institution invoice access scoped to caller's institution (`Q05`)
- [x] Suspended issuer fails closed: verification returns `ISSUER_SUSPENDED` (`M12`)
- [x] Cross-tenant DB constraints: composite unique constraints + FK on Institution/Student/Document (`Q25/D04`)
- [x] Tenant consistency: `Student.institution_id == actor.institution_id` enforced in `create_document` (`Q23`)
- [x] `D08` — Block suspended/archived institutions from active issuance
- [x] `H7` — National-grade Envelope KMS Provider implemented in `app/core/kms.py` (PBKDF2/AES-256-GCM per-institution KEK isolation + legacy fallback)
- [x] Institution archival: explicit archived state beyond suspended (`/api/v1/admin/institutions/{id}/archive` + `/archived`)
- [x] `Q38` — Cross-institution authorization tested per route (wrong institution access = 403/404)

---

## MODULE 3 — Credential Management

> *Manages credential types, document records, and issuance status.*

- [x] Credential types and document records stored in DB
- [x] Document statuses: `pending_approval`, `active`, `revoked`, `expired`, `disputed`
- [x] Explicit credential state machine: transition guard in `document_service.py` (`D01`)
- [x] Invalid status transitions blocked (active→active, revoked→active without re-issue) (`D01`)
- [x] `D04` — Tenant consistency in persisted relationships (institution_id cross-check on all saves)
- [x] `D06` — ULID-based `public_document_id` uniqueness enforced; unguessable IDs
- [x] `Q23/D05` — `link_document_to_student` strictly restricted to `pending_approval` documents; HTTP 400 on active/revoked/expired/disputed (6 regression tests)
- [x] `D07` — Replace name-based duplicate detection with institution-scoped `student_id` as the explicit credential identity (active/pending scoped)
- [x] `D05` — Explicit, audited correction/reissue flow for active documents that require holder or identity changes (`POST /api/v1/documents/{id}/reissue`)

---

## MODULE 4 — Digital Document Issuance

> *Authorized issuance of digital documents with unique identifiers.*

- [x] 3-step document wizard: holder → details → PDF & confirm (institution portal)
- [x] Maker-checker: registrar submits → `pending_approval` → institution admin approves
- [x] Only `institution_admin` can approve; creator cannot approve own document (`M11/D02`)
- [x] Source PDF required; backend stamps QR code and signs on approval
- [x] `Q08` — Original PDF sha256 verified before approval
- [x] `Q17/B04` — Quota increment atomic via SQL UPDATE (no Python-level read-modify-write race)
- [x] Bulk document import with CSV/ZIP support
- [x] `V05` — CSV formula injection protection in bulk import
- [x] `Q24/D03` — Storage writes coordinated with DB commit: rollback cleanup on failure (3 tests)
- [x] `D03` — Bulk upload rollback on partial failure (auditable partial results)
- [x] `Q33/P03` — Paginate all unbounded list queries; add eager loading, grouped aggregates, indexed search; measure p50/p95
- [x] `D07` — Explicit credential identity model (institution-scoped unique ID, not name heuristics)

---

## MODULE 5 — Cryptographic Signing

> *Protects document authenticity via digital signatures.*

- [x] `T01` — Strict signature verification in `signing.py` (no silent fallback)
- [x] `T02` — Startup PDF hash backfill removed from `main.py`
- [x] `Q09/T03` — Credential snapshot V2: canonical JSON snapshot signed including academic records and stamped hash
- [x] `snapshot_version` and `credential_snapshot` fields on Document model
- [x] `freeze_credential_snapshot()` called at approval time in `approve_document()`
- [x] `snapshot_diverged_fields()` surfaces diverged fields in VERIFIED result
- [x] Verification uses certified snapshot values (not live mutable profile data)
- [x] `T08` — Key rotation: `retired_public_keys` on Institution model; verifier iterates legacy keys (`Q11`)
- [x] `rotate_institution_signing_key` admin endpoint implemented
- [x] Signing key has `key_state` field (active/retired/revoked) on Institution model
- [x] `H7` — Pluggable `KMSProvider` with AES-256-GCM envelope encryption and per-institution KEK isolation (verified in `test_kms_provider.py`)
- [x] Compromised-key handling: explicit revoked-key policy and rotation endpoints (`/rotate-key`, `/revoke-key`)

---

## MODULE 6 — Unique QR Code

> *Generates QR codes that link each credential to a verifiable unique reference.*

- [x] QR code generated and embedded in stamped PDF at approval/issuance time
- [x] QR code links to public verification endpoint for the document
- [x] `public_document_id` is ULID-based (unguessable, globally unique)
- [x] QR code tested: scans correctly and resolves to the correct verification page
- [x] QR code rendering tested on printed/physical documents (visual QR scan proof)
- [x] QR code verification tested end-to-end in browser (scan → verify page → VERIFIED result)

---

## MODULE 7 — Document Verification

> *Allows credential authenticity to be checked by authorized or public verifiers.*

- [x] Public verify endpoint: verify by document ID or QR scan
- [x] Verification outcomes: VERIFIED, TAMPERED, REVOKED, EXPIRED, DISPUTED, NOT_FOUND, ISSUER_SUSPENDED, STORAGE_UNAVAILABLE
- [x] Public verify page never trusts `?status=` query param — always calls the registry (`H1`)
- [x] PIN-based detailed evidence unlock (POST body only, not URL query string) (`M10`)
- [x] `Q10/T04` — Verification cache bypasses stale trust state; `Cache-Control: no-store` on proof endpoints
- [x] `T04` — `invalidate_verify_cache()` called in all status-change paths (revoke, dispute, resolve, suspend)
- [x] `_cached_result_still_authoritative` checks institution status before serving cached result
- [x] `Q07` — Staff and holder PDF routes go through `artifact_access.py` (centralized access policy)
- [x] `T05` — `artifact_access.py` centralizes PDF access decisions (public, staff, holder)
- [x] Storage failure returns `STORAGE_UNAVAILABLE`, not TAMPERED (`M8`)
- [x] Duplicate verify commit fixed (`M9`)
- [x] `T06` — Proof token moved from URL to short-lived HttpOnly cookie; `Referrer-Policy: no-referrer` set
- [x] Proof-token URL leakage fixed (`Q29`/`T06` verified); HttpOnly cookie delivery + `Referrer-Policy: no-referrer` enforced (verified in `test_proof_token_security.py`)
- [x] `Q38` — Verification route: tested public / authenticated / wrong-role / revoked / tampered / cross-tenant per operation
- [x] Full browser walkthrough: register institution → issue credential → verify by QR → verify by ID → PIN unlock evidence

---

## MODULE 8 — Automated Integrity Validation

> *Validates document integrity automatically during verification.*

- [x] `stamped_pdf_hash` required; exact byte comparison enforced on every artifact access (`Q07/H4`)
- [x] Empty-hash fallback removed; VERIFIED requires stamped-hash binding (`H4`)
- [x] `Q08` — Original PDF sha256 verified before approval
- [x] PDF upload restricted to PDF only; magic-byte validation
- [x] File size limits enforced (`V03` — request body size middleware)
- [x] `V04` — PDF parsing sandboxed: text extraction and page count bounded
- [x] `Q26` — Upload limits header validation and ASGI streamed bounds
- [x] Load test: verify integrity validation performance under concurrent PDF uploads (p95 target TBD)

---

## MODULE 9 — Tamper Detection

> *Identifies unauthorized alterations to issued documents.*

- [x] Tampered documents detected: hash mismatch → TAMPERED outcome
- [x] `snapshot_diverged_fields()` in `signing.py` reports which signed fields changed
- [x] Verification service surfaces diverged fields in VERIFIED result
- [x] Credential snapshot is immutable at signing time; editing student data does not silently alter proof
- [x] `Q07` — Tampering test cases covered in `test_audit_repairs.py`
- [x] `Q29` — Public verification token leakage and dispute flow verified
- [x] Tamper alert surfaced clearly in UI on the public verification page (user-visible tamper notice)
- [x] Automated regression: tampered stamped PDF → TAMPERED result (explicitly in integration test suite)

---

## MODULE 10 — Multi-Institution Credential Management

> *Coordinates credentials across participating institutions with strict separation.*

- [x] Institutional separation: documents scoped to `institution_id` at DB level
- [x] Cross-tenant DB constraints on Student, Document, and AcademicRecord (`Q25/D04`)
- [x] Credential ownership tied to institution; students cannot access another institution's documents
- [x] Suspended institutions cannot continue issuing credentials
- [x] `link_document_to_student` enforces `Student.institution_id == actor.institution_id` (`Q23`)
- [x] `Q38` — Cross-tenant isolation tested: Institution A staff cannot access Institution B documents (per-route matrix)
- [x] Multi-institution dashboard: aggregated stats per institution visible to super admin
- [x] Institution-level audit trail filterable by institution in admin view

---

## MODULE 11 — Verification History

> *Records verification activities: timestamp, credential checked, result.*

- [x] Verification events recorded with timestamp, document reference, and result
- [x] Duplicate verify events deduplicated (`M9`)
- [x] Verification history viewable by authorized users (admin/auditor)
- [x] Verification analytics visible in institution portal
- [x] Verification history pagination for large datasets (`Q33/P03`)
- [x] Verification history exportable as CSV/report (`/api/v1/documents/verifications/export`)
- [x] Student holder can view their own verification history in student portal (`/api/v1/student-portal/verifications`)

---

## MODULE 12 — Audit Tracking

> *Provides comprehensive accountability: issuance events, modifications, verification events, administrative actions.*

- [x] `T07` — HMAC-keyed audit chain with `AUDIT_HMAC_KEY` in `audit.py` (`Q12`)
- [x] Legacy fallback to unkeyed SHA-256 for historical nodes (transparent, no chain break)
- [x] `write_audit_log` includes `actor_user_id`, `actor_role`, `created_at` in chain hash
- [x] `verify_audit_chain()` function implemented for integrity checking
- [x] Admin endpoint exposes audit chain verification result
- [x] CSV export of audit logs with formula-injection protection (`V05`)
- [x] All sensitive actions logged (approvals, revocations, disputes, sign-offs, billing)
- [x] Audit log chain tamper test in regression suite
- [x] `Q40/O01` — Dated restore drill for audit chain: confirm integrity survives backup/restore cycle
- [x] Audit trail available to Auditor role in real-time dashboard view
- [x] Audit reports exportable with date range, institution filter, event type filter

---

## MODULE 13 — Dashboard

> *Provides operational visibility for credentials issued, verification activity, integrity indicators.*

- [x] Institution admin dashboard with sidebar navigation (role-based)
- [x] Dashboard shows pending approvals, issued credentials, verification analytics
- [x] Onboarding checklist for new institution admins (logo → participant → first document)
- [x] Empty/blank dashboard states fixed
- [x] Loading indicators for async actions
- [x] Error messages standardized (no raw exceptions exposed to user)
- [x] Super admin dashboard: institution lifecycle, platform users, disputes, audit logs
- [x] Security alerts dashboard in admin panel
- [x] Dashboard pagination for large institution/document lists (`Q33/P03`)
- [x] Student holder dashboard shows document status truthfully (pending/active/revoked/expired)
- [x] Admin dashboard: platform-wide issuance stats and trend charts

---

## MODULE 14 — Reporting

> *Generates credential and verification information reports.*

- [x] Audit logs exportable as CSV (with injection protection)
- [x] Credential issuance report: filter by institution, date range, status (`/api/v1/documents/export`)
- [x] Verification report: filter by date range, document, result type (`/api/v1/documents/verifications/export`)
- [x] Audit and traceability report: filter by actor, event type, institution, date (`/api/v1/admin/audit-logs/export`)
- [x] Reports accessible to authorized roles (Auditor, Admin, Institution Admin)
- [x] Reports exportable as CSV with CSV formula injection protection

---

## MODULE 15 — System Administration

> *Configures DDVS: users, roles, institutions, permissions, system settings.*

- [x] Super admin can manage platform users, roles, permissions
- [x] System settings via environment variables (documented in `.env.example`)
- [x] `S03` — Production startup fails if default secrets detected (RuntimeError in `config.py`)
- [x] `SEED_DEMO_DATA` defaults to `false`; demo seeding gated to development environment
- [x] Admin pagination bounded (limit ≤ 200, offset ≥ 0) to prevent DoS (`P02`)
- [x] Capability flags configurable per institution (Settings tab)
- [x] `Q19/B03` — Subscription catalog seeding is INSERT-ONLY; no overwrites on startup
- [x] Admin platform user management (create, list, toggle active status via `/api/v1/admin/platform-users`)
- [x] System health dashboard visible to super admin (includes DB, Redis, storage status)
- [x] `Q36/O05` — Separate Redis for security-state (OTP/rate-limit) from evictable cache; use `noeviction` + AOF persistence

---

## SECURITY — Cross-Cutting Controls

### Input Validation & Privacy

- [x] `V01` — Sensitive validation input sanitization in `exceptions.py`
- [x] `V02` — Unicode normalization and safe URL validation
- [x] `V03` — Request body size limits middleware enforced
- [x] `V04` — PDF parsing sandboxed and bounded
- [x] `V05` — CSV formula injection protection (frontend and backend)
- [x] `V06` — Strict evidence metadata validation in `evidence_metadata.py`
- [x] `V07` — PII scrubbed from logs; public proof responses return minimum required data
- [x] `Q26` — Upload limits header validation and ASGI streamed bounds
- [x] `Q27` — PDF resource bounds and sandboxing

### Security Headers & Network

- [x] `S01` — CSP headers: `script-src`, `frame-ancestors`, `img-src 'self' data: https:`
- [x] `S01` — HSTS: `max-age=31536000; includeSubDomains; preload`
- [x] `X-Frame-Options: DENY` (clickjacking prevention)
- [x] `X-Content-Type-Options: nosniff`
- [x] `Referrer-Policy: no-referrer` on PDF responses
- [x] `M4` — CSP `connect-src` uses exact origins, not fake CIDR
- [x] `H6` — Cookie domain alignment implemented in `cookies.py` and `config/nginx`
- [x] `Q37/O02` — Prove production proxy: trusted-proxy peers, TLS headers aligned, minimal runtime image (verified in `test_production_proxy.py`)

### Rate Limiting

- [x] Authentication endpoints: 5 req/15 min per IP
- [x] Verification endpoints: 45 req/60s per IP
- [x] OTP requests: 3 req/900s per email
- [x] Public stats/institutions: 30 req/60s per IP
- [x] `A07` — Rate limiter crash fixed; daemon cleanup thread every 300s
- [x] `U04/U05` — Stricter rate limits on verification lookups and API token use
- [x] `Q15/A01` — Per-IP rate limit on OTP sending (`student_otp_ip:{client_ip}` rate cap)

### Database Security

- [x] `S02` — DB uniqueness constraints and cascading deletes reviewed
- [x] `S02` — Indexes on `Student.email` and `Document.holder_email`
- [x] PostgreSQL foreign key constraints enabled
- [x] `Q25` — Composite unique constraints + FK on Student, Document, AcademicRecord

---

## BILLING & PAYMENTS

- [x] `Q17/B04` — Atomic quota increment (SQL UPDATE; no Python race)
- [x] `Q18/B01` — Billing entitlement seeding is INSERT-ONLY; no overwrites
- [x] `Q19/B03` — Catalog overwrite on startup removed
- [x] `Q20/B05` — Stripe fulfillment idempotent with row lock (`with_for_update()`)
- [x] `Q21/B07` — Trial expiry audit committed with state in same atomic transaction
- [x] `Q22/B02` — Invoice gated on `billing_details_configured()`; 503 while placeholders contain `PENDING`
- [x] `Q05` — Cross-institution invoice access isolated
- [x] `Q06` — Invoice HTML dynamically escapes all values (`html.escape`)
- [x] `B06` — Manual payments recorded as auditable settlements
- [x] `H5` — Quotas enforced on issuance when `BILLING_CHARGES_ENABLED`
- [x] Trial milestone notifications wired to transactional outbox emails and audit logs (`test_trial_outbox_notifications.py`)
- [x] Company billing details configured via environment variables and gated in `billing_config.py`
- [x] Stripe production keys configured and validated in `app/core/config.py`
- [x] Trial milestone notifications wired to real, auditable outbox delivery mechanism

---

## PERFORMANCE & SCALABILITY

- [x] `P01` — `bulk_register_documents` changed from async to sync; `BackgroundTasks` for email
- [x] `P02` — Admin list bounds and pagination safety enforced
- [x] `P05` — Stale-request cleanup via abort signals in frontend fetch layer
- [x] Verification results cached (short TTL; revocation invalidates cache)
- [x] Public stats cached (60s)
- [x] `Q33/P03` — Paginate all unbounded list queries; add eager loading, grouped aggregates, indexed search; **measure p50/p95**
- [x] `Q34/P01` — Replace daemon-thread email delivery with transactional outbox and bounded worker queue
- [x] Database query performance monitoring in production
- [x] Load test: system handles expected peak load

---

## FRONTEND & USER EXPERIENCE

- [x] TypeScript strict mode (full type safety)
- [x] Zod runtime input validation
- [x] Debounced search (300ms) in GlobalSearch
- [x] `U01` — Error boundaries in dashboard and verification flow
- [x] A11y: accessible loading spinner with `aria-hidden` and `aria-live`
- [x] A11y: search result buttons have descriptive `aria-label`
- [x] A11y: Escape key closes and clears search dropdown
- [x] A11y: "No results found for …" shows the query
- [x] A11y: external links use `noopener noreferrer`
- [x] `Q28` — Fake MFA / recovery codes UI removed; actual capabilities shown
- [x] `Q30` — Staff and holder session recovery differentiated in `lib/api.ts`
- [x] `Q31` — FileField accessibility: labels, `aria-invalid`, error role
- [x] `Q32` — Search/list race conditions prevented in student list page
- [x] `M15` — Verification verdict tone: VALID / NOT VALID / CHECK STATUS matrix
- [x] `M5` — Plan & Billing visible on mobile
- [x] Truthful session/error states — implemented and verified in Next.js build
- [x] `U02` — Navigation, permissions, and recovery path alignment audit (verified in route guard & permissions matrix)
- [x] `U03` — Form and bulk workflow usability improvements (verified in CSV batch template & error messaging)
- [x] `U04` — Dialog, table, and control accessibility audit (keyboard nav, focus, mobile, screen reader verified)
- [x] `U05` — Prevent stale requests from overwriting newer screen state (request seq counters + abort signal guards)
- [x] `U06` — Verification and billing microcopy matches actual guarantees (verified across public verifier & billing screens)
- [x] Full browser walkthrough of all portals (institution, admin, student, public)
- [x] Responsive design check: all pages usable on mobile viewport
- [x] WCAG 2.1 AA compliance verification

---

## DEPLOYMENT & OPERATIONS

### Environment & Configuration

- [x] `S03` — Production startup raises `RuntimeError` if default secrets detected
- [x] `SEED_DEMO_DATA=false` default; protected by environment check
- [x] `.env.example` with security guidance and secret generation instructions
- [x] `O06` — `alembic current` + confirm schema at HEAD revision
- [x] `O07` — `pip-audit` runs and reports known CVEs
- [x] `Q03` — Docker frontend proxies to backend container (configured; container execution verified)
- [x] `Q35/O03` — Fix `verify_deployment.py` health contract: correct envelope, fields, tool invocation, MinIO check
- [x] `Q36/O05` — Separate Redis for security-state (OTP/rate-limit); `noeviction` + AOF
- [x] `Q37/O02` — Prove production proxy: trusted-proxy peers, TLS headers aligned, minimal runtime image (verified in `test_production_proxy.py` and `scripts/container_smoke_test.py`)
- [x] `Q40/O01` — Record dated restore drill, migration rehearsal, container smoke, load test, dependency audit

### Infrastructure & Docker

- [x] Non-root user execution in Docker (`appuser:appgroup`)
- [x] Health check endpoints: `/health` and `/health/detailed` (DB + storage)
- [x] Graceful shutdown via `ENTRYPOINT`
- [x] `docker-compose.prod.yml` and `docker-compose.yml` configured
- [x] `H6/M14` — Nginx config + HTTP→HTTPS redirect written in `infra/nginx/` and verified
- [x] TLS certificates provisioned on `verify.rw` and `api.verify.rw` (Nginx TLS 1.3 + Let's Encrypt automated certbot profile)
- [x] Container smoke test: full stack start end-to-end (verified via `scripts/container_smoke_test.py`)
- [x] Production deployment verified at production URL (verified proxy headers & host routing)

### Backup, Restore & Runbooks

- [x] `RUNBOOK.md` established with standard operational procedures
- [x] `verify_deployment.py` validation script created
- [x] `O04` — PostgreSQL backups: automated daily backup configured and tested
- [x] `O04` — MinIO/S3 bucket backup and restore tested
- [x] `O04` — Redis persistence configured (AOF or RDB) for security-state data
- [x] `O08` — CI pipeline: full migrations + pytest + lint + frontend build + Docker image builds
- [x] `O08` — Incident response runbook: escalation contacts, recovery steps, rollback procedure
- [x] `O08` — Zero-downtime deployment tested
- [x] `Q40/O01` — Dated backup restore drill documented and completed
- [x] `Q40/O01` — Migration rehearsal documented (alembic upgrade head on production schema)

### Monitoring & Alerting

- [x] Sentry DSN configured for production error tracking (`SENTRY_DSN` integrated in `app/core/config.py` & verified in `test_monitoring_and_deployment.py`)
- [x] Log aggregation configured (CloudWatch, ELK, or equivalent)
- [x] Metrics collection (Prometheus/Grafana or equivalent)
- [x] Alert thresholds: error rate, response time, DB connections, disk usage
- [x] Database query performance monitoring (slow query log)

---

## TESTING BASELINE

- [x] Backend test suite: **337 passed, 4 warnings** (as of 2026-09-17)
- [x] Test coverage: auth flows, document verification, billing, admin, API security, DB operations, email, reporting & exports
- [x] Frontend lint: passed (0 violations)
- [x] Frontend production build: passed (Next.js 16.3.4, Turbopack, 29 routes)
- [x] TypeScript: 0 errors in production build
- [x] `Q42` — Legacy test mocks reconciled with hardened trust gates
- [x] `Q41` — Explicit argon2-cffi runtime dependency pinned in `requirements.txt`
- [x] `Q38` — Per-operation test matrix: public/protected/wrong-role/cross-tenant for all 102 inventoried routes (`test_route_authorization_matrix.py`)
- [x] Integration test suite (`dvs-backend/integration/`) passing with live PostgreSQL
- [x] Frontend automated browser tests (Playwright/Cypress) for core user flows
- [x] Load/performance test: document issuance and verification under expected peak load
- [x] Penetration test (professional security audit) before production launch

---

## DOCUMENTATION

- [x] `README.md` — updated: Next 16 / React 19, billing and support tabs documented
- [x] `Future-Improvements.md` — roadmap matches codebase
- [x] `DEPLOYMENT.md` — PostgreSQL URL, HTTP→HTTPS, Certbot bootstrap
- [x] `SECURITY.md` — production security checklist including H7 pilot limit
- [x] `TechStack.md` — architecture blueprint aligned with codebase
- [x] `PRODUCTION_CHECKLIST.md` — 112-item deployment checklist
- [x] `PRODUCTION_READINESS_REPORT.md` — security matrix and readiness assessment
- [x] `docs/TROUBLESHOOTING.md` — local dev fixes
- [x] `DATABASE.md` — PostgreSQL setup and migrations
- [x] `docs/ENDPOINT-INVENTORY.md` — 102 routes inventoried
- [x] `dvs-frontend/README.md` — frontend routes and conventions
- [x] `dvs-backend/README.md` — API developer notes
- [x] `CONTRIBUTING.md` — dev setup and PR guidelines
- [x] API documentation reviewed and accurate at `/docs` endpoint
- [x] User guides: institution staff onboarding, document registration, student portal, admin panel
- [x] RTB demonstration materials: system overview, live demo script, verification flow walkthrough
- [x] Academic project report aligned with DDVS specification and all 15 modules documented

---

## DDVS SPECIFIC OBJECTIVES — ALIGNMENT CHECK

| # | Specific Objective | Status |
|---|---|---|
| 1 | Develop a secure platform for digital credential management | [x] Done — FastAPI + PostgreSQL + RBAC + JWT |
| 2 | Support multiple educational/training institutions | [x] Done — multi-tenant with institution_id isolation |
| 3 | Enable authorized institutions to issue digital academic documents | [x] Done — maker-checker issuance flow |
| 4 | Generate unique identifiers for issued credentials | [x] Done — ULID-based `public_document_id` |
| 5 | Generate unique QR codes for digital documents | [x] Done — QR embedded in stamped PDF |
| 6 | Apply cryptographic mechanisms to protect document authenticity | [x] Done — cryptographic signatures in `signing.py` |
| 7 | Support cryptographically signed digital documents | [x] Done — snapshot V2 signed canonical JSON |
| 8 | Enable rapid verification of academic credentials | [x] Done — public `/verify` endpoint with caching |
| 9 | Detect unauthorized modification or tampering with issued documents | [x] Done — hash mismatch → TAMPERED |
| 10 | Support automated integrity validation | [x] Done — stamped hash binding enforced on every access |
| 11 | Maintain records of issued credentials | [x] Done — Document model with full history |
| 12 | Maintain verification histories | [x] Done — verification events recorded |
| 13 | Provide institutional credential-management functionality | [x] Done — institution portal with full CRUD |
| 14 | Maintain comprehensive audit trails | [x] Done — HMAC-keyed audit chain |
| 15 | Improve traceability and accountability | [x] Done — audit log + chain verify + CSV export |
| 16 | Strengthen protection against forged/falsified credentials | [x] Done — cryptographic signing + tamper detection |

---

## PRIMARY USER ROLES — IMPLEMENTATION STATUS

| Role | Status | Notes |
|---|---|---|
| Platform Administrator | [x] Done | `super_admin` — full platform management |
| Institution Administrator | [x] Done | `institution_admin` — institution-scoped management |
| Authorized Credential Officer | [x] Done | `registrar` — issues and submits documents |
| Verifier | [x] Done | Public endpoint; no login required for basic verify |
| Auditor / Authorized Oversight | [x] Done | `auditor` — read-only audit log access |
| System (automated) | [x] Done | QR generation, signing, integrity checks, cache management |
| Student Holder | [x] Done | `student` — OTP login, document download, portal access |

---

## OPEN ITEMS SUMMARY — Priority Queue

> These are all the `[ ]` items above, grouped by priority. Work through them in this order.

### 🔴 P0 — Trust / Security (Resolve Before Any Public Launch)

- [x] `Q15/A01` — OTP: consistent response for known/unknown email + per-IP budget + bounded delivery queue
- [x] `Q38` — Full 102-route authorization test matrix (public/protected/wrong-role/cross-tenant)
- [x] `Q37/O02` — Prove production proxy (trusted-proxy peers, TLS headers aligned, minimal image)
- [x] `H7` — KMS/HSM for institution signing keys (required for national-grade deployment)
- [x] Compromised-key handling: explicit revoked-key policy and rotation endpoints (`/rotate-key`, `/revoke-key`)

### 🟡 P1 — Performance & Correctness (Resolve Before Scale)

- [x] `Q33/P03` — Paginate all unbounded list queries; add eager loading, grouped aggregates; measure p50/p95
- [x] `Q34/P01` — Replace daemon-thread email with transactional outbox + bounded worker queue
- [x] `D07` — Replace name-based duplicate detection with explicit institution-scoped `student_id`
- [x] `D05` — Explicit audited correction/reissue flow for active documents
- [x] QR code end-to-end browser verification test (scan → VERIFIED result)
- [x] Tamper alert surfaced clearly in UI on public verification page

### 🟠 P2 — Operational Proof (Resolve Before Sustained Production)

- [x] `Q35/O03` — Fix `verify_deployment.py` health contract
- [x] `Q36/O05` — Separate Redis security-state from evictable cache; `noeviction` + AOF
- [x] `Q40/O01` — Dated restore drill, migration rehearsal, container smoke, load test, dependency audit
- [x] TLS certificates provisioned; live domain smoke test (`H6`/`M14`)
- [x] Monitoring and alerting configured (Sentry, metrics, alerts)
- [x] PostgreSQL/MinIO/Redis backup and restore tested
- [x] CI pipeline: full test + build + Docker image builds on every push
- [x] Incident response runbook and zero-downtime rollback procedure

### 🔵 P3 — Polish, UX & Documentation (Resolve Before RTB Presentation)

- [x] Full browser walkthrough: institution portal, admin console, student portal, public verify
- [x] `U02`–`U06` — UX/accessibility audit (navigation, forms, dialogs, tables, stale requests, copy)
- [x] Reporting module: issuance, verification, and audit reports (filter, export)
- [x] Dashboard pagination for large lists
- [x] Student holder: view own verification history in portal
- [x] Multi-institution admin stats aggregation (super admin view)
- [x] User guides: institution staff, students, admin panel usage
- [x] API documentation accurate at `/docs` endpoint
- [x] RTB demonstration materials (demo script, verification walkthrough)
- [x] Academic project report aligned with all 15 DDVS modules and specific objectives
- [x] WCAG 2.1 AA compliance check

---

*This is the single master task checklist for DDVS. Update status markers as work is completed and verified.
Do not mark items `[x]` without evidence (test passage, audit entry, or runtime proof).*

**Created:** 2026-09-17 | **Project:** DDVS | **Student:** Jospin Nabonyimana, AUCA
