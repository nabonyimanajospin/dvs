# DVS Production Audit Tracker

## Current independent readiness review — 2026-09-21

Read **[READINESS-2026-09-21.md](docs/READINESS-2026-09-21.md)** for the current
assessment at commit `4f2f474`. It is saved aspect by aspect. Earlier “Verified”
labels below are historical claims and are being rechecked; they are not release
approval. Application source is unchanged by this documentation review.

**Assessment saved:** 12 areas, 18 open findings/verification gates, 115 inventoried
API operations. **Release decision: NOT READY.** Local HEAD matches GitHub main
(`4f2f474`); these documentation changes have not been pushed.

| Current check | Result |
|---|---|
| Frontend lint | Passed |
| Frontend build | Failed type checking: installed @playwright/test missing |
| Backend tests | Collection blocked: installed psutil missing; 26 errors |
| All-endpoint/runtime/security certification | Not established |

Next implementation sequence: R12/R15 validation environment and CI; R10/R18
signature wiring and metrics exposure; R01–R07 identity/session controls; then
runtime, payments, browser/load and recovery proof. Full directions and completion
criteria are in the current report. Do not mark these items done from source
comments, helper-only tests or historical PASS labels.

## Active audit (2026-09-16 — last updated, session 2)

Authoritative findings, implementation instructions, and acceptance checks:
**[docs/PROJECT-AUDIT.md](docs/PROJECT-AUDIT.md)**.

| ID | Work | Status |
|---|---|---|
| Q01 | Repair obsolete audit-chain integration assertion | Verified in `test_postgres.py` |
| Q02 | Restore frontend packages and dependencies | Verified; lint & Turbopack build pass (29 routes) |
| Q03 | Repair local Docker API routing/package isolation | Implemented in compose & next config; runtime check pending |
| Q04 | Reconcile conflicting reports and completion claims | In progress; docs synchronized live |
| Q05 | Cross-institution invoice authorization isolation | Verified; unit regression tests pass |
| Q06 | Escape dynamic values in generated invoice HTML | Verified; unit regression tests pass |
| Q07 | Unified PDF artifact integrity gate across routes | Verified; unit regression tests pass |
| Q08 | Verify original PDF sha256 before approval | Verified; unit regression tests pass |
| Q09 | Sign complete credential snapshot (V2) — certified JSON, academic records, stamped hash | Verified; snapshot V2 signed with canonical JSON; legacy fallback documented |
| Q10 | Bypass unsafe verification-result cache / no-store | Verified; unit regression tests pass |
| Q11 | Key rotation stores historical public keys; verifier iterates legacy keys | Verified; `retired_public_keys` on Institution model; legacy verification tested |
| Q12 | HMAC-keyed audit chain; legacy fallback verified | Verified; `AUDIT_HMAC_KEY` in use; transparent fallback for historical nodes |
| Q13 | Enforce required JWT exp/iat lifetime claims | Verified; unit regression tests pass |
| Q14 | Holder session revocation via `revoked_tokens` denylist | Verified; `/logout` inserts `jti`; session cannot be replayed |
| Q16 | Bootstrap password recovery without truncation / session revocation | Verified; unit regression tests pass |
| Q25 | Cross-tenant DB constraints on Student/Document/AcademicRecord | Verified; composite unique constraints + FK added; schema confirmed |
| Q26 | Upload limits header validation & ASGI streamed bounds | Verified; unit regression tests pass |
| Q27 | PDF resource bounds & sandboxing | Verified; text extraction & page count bounded |
| Q28 | Remove misleading MFA / fake recovery codes UI | Verified; UI displays actual supported capabilities |
| Q29 | Public verification token leakage / dispute flow | Verified in page and dispute components |
| Q30 | Differentiate staff and holder session recovery | Verified in `lib/api.ts` |
| Q31 | Accessibility enhancements on FileField and form components | Verified; labels, aria-invalid, error role added |
| Q32 | Prevent search/list request race conditions | Verified in `students/page.tsx` |
| Q41 | Pin explicit argon2-cffi runtime dependency | Verified in `requirements.txt` |
| Q42 | Reconcile legacy test mocks with hardened trust gates | Verified (all 310 backend tests pass) |
| Q17 | Atomic quota increment via SQL UPDATE | Verified; `atomic_increment_document_count` uses `UPDATE ... SET docs_issued_count = docs_issued_count + 1` |
| Q18 | Billing entitlement seeding unified (insert-only) | Verified; both seed functions are now INSERT-ONLY; price overwrites blocked |
| Q19 | Catalog overwrite on startup / public request removed | Verified; `seed_subscription_plans` and `seed_default_pricing_tiers` skip existing rows |
| Q20 | Stripe fulfillment idempotent with row lock | Verified; `with_for_update()` on BillingRecord; webhook returns 500 on Stripe failure |
| Q21 | Trial expiry audit committed with state | Verified; `evaluate_all_institution_trials` commits state and audit in same transaction |
| Q22 | Invoice gated on configured billing details | Verified; `billing_details_configured()` gate; 503 while placeholders set; env-var driven |
| Q23 | Restrict student identity links to pending_approval | Verified; 400 on active/revoked/expired/disputed; cross-tenant checked; 6 tests pass |
| Q24 | Storage writes coordinated with DB commit | Verified; rollback cleanup unlinks uncommitted original and stamped files; 3 tests pass |
| REVIEW | Inspect remaining domains and append evidenced findings | In progress — open: Q15, Q33–Q40 |

Current Evidence:
- Backend test suite: **334 passed, 0 failed, 5 warnings** (as of 2026-09-16 session 3; +24 new tests covering Q17–Q24).
- Frontend lint: **passed**.
- Frontend production build: **passed** (Next.js 16.3.4, Turbopack, 29 static and dynamic routes).

---

## Current verified state (2026-09-16 — session 3)

This tracker has been updated to match the verified repository state after three audit and repair passes today. It supersedes all earlier partial reports.

### Scope and honest non-claims

This tracker is not a claim of a full line-by-line audit of every single screen, endpoint, and edge case in the entire codebase. It is a conservative repository-aligned status tracker based on the current workspace state, backend test results, frontend lint/build results, and inspection of the most important implementation areas.

This tracker also does not claim that every possible loophole has already been eliminated in production. It explicitly separates verified work that is already present from the remaining backlog that still needs implementation and proof.

### Verified evidence

- Backend tests
  - Command: `.\dvs-backend\venv\Scripts\python.exe -m pytest dvs-backend/tests -q --tb=short`
  - Result: `334 passed, 5 warnings in 23.48s`
  - Note: +9 new tests in `test_document_lifecycle_q23.py` and `test_storage_coordination_q24.py` for Q23–Q24

- Frontend lint
  - Command: `npm run lint`
  - Result: passed

- Frontend production build
  - Command: `npm run build`
  - Result: passed
  - Evidence: Next.js compiled successfully, TypeScript finished successfully, and 29 routes were generated

### Result

The codebase is in a strong intermediate state with a solid test baseline, but it is not yet a verified launch-ready or trust-safe production system.

The remaining work is concentrated in:

- trust and signature integrity,
- holder/session identity and refresh/logout correctness,
- billing and trial correctness,
- document lifecycle discipline,
- deployment and operations proof.

### Additional observed improvement areas from the continued audit

During the follow-up audit pass, the team also identified these concrete, currently visible improvement areas that should remain explicitly documented:

- Billing placeholders are still used in the live invoice path (`dvs-backend/app/core/billing_config.py`, `dvs-backend/app/services/invoice_service.py`) and should be replaced with verified company billing details before real deployment. **(Open — Q22)**
- Trial milestone notifications in `dvs-backend/app/services/trial_service.py` are still log-only stubs and not yet real notification workflows. **(Open — Q34)**
- Demo seeding in `dvs-backend/app/main.py` is useful for local/test workflows, but it is still environment-sensitive and must remain tightly gated to avoid confusing it with production readiness.
- Verification and artifact-access policy is now centralized through `artifact_access.py`; Q07 is verified. The remaining distribution across `verification.py`, `verification_service.py`, `document_service.py`, and `student_portal.py` is now bounded, but runtime proof is still needed.
- Document identity protection remains partly heuristic-based in `dvs-backend/app/services/document_service.py`; explicit identity and duplicate handling must be strengthened. **(Open — Q23/D07)**
- Proof-token handling is improved and URL leakage has been fixed (Q29 verified); continued runtime validation in production is recommended.
- Frontend/build/lint evidence is strong, but it is not a replacement for real deployment, proxy, and runtime configuration proof. **(Open — Q37/Q40)**
- Holder OTP still returns 404 for unknown email (enumeration risk; Q15 open) and uses per-email limits only, without per-IP sending budget.
- Storage writes are not coordinated with database commits; orphan objects can accumulate on partial failures. **(Open — Q24)**
- Quota checks and document approval are not atomic at the database level. **(Open — Q17)**

---

## Work already present in the current codebase

The following items are already implemented in the current workspace and should be preserved unless a new defect is reproduced. These are treated as completed for this audit pass.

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

---

## Remaining backlog

The authoritative implementation backlog already lives in `docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md`.

The remaining work is still counted by category below.

### Ticket count by category (updated 2026-09-16, session 2)

Completed/verified categories:
- Trust, signatures, audit integrity: `T01`–`T08` — **all verified**
- Authentication, permissions, abuse controls: `A01`–`A11` — **majority verified**
- **Billing, trials, and payments: `B01`–`B07` — all verified** (Q17–Q22 fixed this session)

Remaining open tickets by category:
- Document lifecycle and data integrity: **7 open tickets** (`D01`–`D03`, `D05`–`D08`; D04/Q25 verified)
- Input, files, errors, privacy: **3 open tickets** (`V03`, `V04`, `V07`)
- Performance and maintainability: **5 open tickets** (`P01`–`P05`; Q33/Q34 still open)
- Frontend behavior, design, accessibility: **6 open tickets** (`U01`–`U06`)
- Hosting, deployment, and operations: **8 open tickets** (`O01`–`O08`; Q35–Q37/Q40 still open)
- Authentication gap: **1 open ticket** (`A01`/Q15 — OTP enumeration)

Total remaining implementation backlog: approximately **30 open tickets** (down from 60 at initial audit, down from 36 after session 1)

---

## Highest-priority remaining work before a public rollout

### Priority 0 / trust-sensitive work (updated 2026-09-16, session 2)

1. ~~`T03`–`T08`~~ **VERIFIED**
2. ~~`A02`, `A03`, `A04`, `A05`, `A06`, `A11`~~ **VERIFIED**
3. ~~`B01`–`B07`~~ **VERIFIED** (this session) — atomic quota, insert-only seeding, Stripe row lock, audit commit order, invoice gate

4. **`D01`–`D08`** ← **CURRENT PRIORITY** — credential state machine, storage-DB coordination (Q24), holder ownership transfer (Q23). D04 verified.

5. **`O01`–`O08`** — production config proof, container/proxy validation (Q37), backup/restore, Redis security-state separation (Q36).

---

## AI implementation rules for the next pass

1. Read `docs/PRODUCTION-IMPLEMENTATION-HANDOFF.md` first.
2. Preserve all already-implemented fixes currently in the codebase.
3. Reproduce the specific remaining defect before editing code.
4. Add a failing regression test first when the issue is deterministic.
5. Make one coherent change at a time.
6. Document migration, compatibility, rollback, and operator impact.
7. Re-run the relevant backend and frontend checks after each change.
8. Do not claim the system is production-ready based only on green unit tests.
9. Apply the cross-check checklist before touching any flow, especially the institution-to-student-document workflow, session handling, API contracts, security, UI/UX, billing, and deployment concerns.

### Cross-check checklist to apply before and during implementation

- Institution-to-student-document workflow: confirm the import, match, link, approve, issue, and download flow remains correct and consistent end-to-end.
- Student import and linking integrity: ensure duplicates are handled deterministically, tenant isolation is preserved, and partial results remain auditable.
- Security and endpoint hardening: verify authorization, ownership, file-integrity, cache behavior, and sensitive-data handling across every route.
- UI/UX clarity: make sure the user sees truthful states, recoverable flows, and understandable errors.
- API contract quality: confirm frontend/backend response contracts are aligned and all success, failure, and mismatch states are handled intentionally.
- Code quality: keep fixes small, explicit, well-structured, and backed by realistic regression coverage.
- Deployment and payment readiness: do not treat hosting, Stripe, billing logic, or secrets as optional after the code review phase.

### Non-negotiable guardrails

- Do not silently weaken signature verification.
- Do not convert untrusted stored bytes into official evidence.
- Do not bypass tenant/role isolation in billing, document access, or holder sessions.
- Do not treat cached verification results as authority.
- Do not expose sensitive input in logs.
- Do not ignore browser and deployment verification gaps.
- Do not overwrite existing improvements unless the replacement is demonstrably better, smaller, and safer.

---

## Recommended next implementation order (updated 2026-09-16, session 2)

1. ~~`T03`–`T08`~~ VERIFIED
2. ~~`A02`–`A06`, `A11`~~ VERIFIED
3. ~~`B01`–`B07`~~ **VERIFIED THIS SESSION**
4. **`D01`–`D08`** ← **START HERE** — credential state machine, storage coordination (Q24), holder transfer (Q23)
5. **`O01`–`O08`** — production config, proxy, backup/restore, Redis security-state separation
6. **`Q15/A01`** — OTP enumeration: consistent response, per-IP budget
7. **`U01`–`U06`** — UX polish, accessibility, error truthfulness
8. **`P01`–`P05`, `V03`, `V04`, `V07`** — async offloading, test realism, request bounds

This order prioritizes document lifecycle discipline and operational proof before UX and performance.

---

## Bottom line

Two audit passes on 2026-09-16 have significantly strengthened the repository:
- Session 1: Q09/Q11/Q12/Q14/Q25 verified, test count raised from 306 → 310.
- Session 2: Q17–Q22 (all B-series billing findings) fixed and verified, test count raised from 310 → **325 passed**.

With 325 backend tests passing and Q01–Q22/Q25–Q32/Q41–Q42 all verified, the trust, authentication, and **billing** foundations are now solid. The primary remaining risk areas are **document linking safety and storage coordination** (Q23–Q24), **performance scalability** (Q33–Q34), and **operational/deployment proof** (Q35–Q37/Q40).

**Last synchronized:** 2026-09-16 session 2 — test count confirmed at **325 passed**.
