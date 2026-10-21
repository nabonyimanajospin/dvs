# DVS System Improvement Roadmap

This document is the working handoff for improving DVS in small, verifiable steps. Update the status and evidence in this file whenever a milestone changes. The goal is a dependable system with clear user flows, secure boundaries, and fast responses; do not treat a green build as proof that a business flow is correct.

## How to work through this roadmap

1. Read the current implementation, project guidance, and tests before changing a module. Trace a user action through the UI, API, authorization, persistence, and resulting state.
2. Keep each change focused and reviewable. Preserve existing contracts unless a contract change is required; update every caller and test when one changes.
3. For each milestone, add or update focused tests for success, invalid input, unauthorized access, and failure/retry behavior where relevant. Run those tests, the affected package checks, and the full CI checks before calling it complete.
4. Record the exact commands, results, known limitations, and any required follow-up below. Never describe a check as passing unless it was run successfully.
5. Protect real user data and secrets. Use test fixtures for destructive flows, validate inputs at trust boundaries, enforce authorization on the server, and avoid logging credentials or personal data.

## Delivery order

| Order | Area | Status | Dependencies and completion criteria |
|---|---|---|---|
| 0 | Baseline and CI | In progress | Current `.github/workflows/ci.yml` runs backend unit/integration, frontend lint/unit/build, and Docker builds. A focused Chromium navigation check is now part of CI; broader browser coverage remains future work. |
| 1 | Institution portal navigation and shell | Implemented; remote CI status unverified | Desktop sidebar collapses to an icon rail, expands on pointer/focus, can be pinned, remains keyboard accessible, and preserves role-based links. Keep mobile navigation independent. Verify desktop and mobile behavior. |
| 2 | Authentication, sessions, and authorization | In progress | Trace sign-in, refresh, expiry, logout, password recovery, and role guards end to end. Fail closed, explain recoverable errors, prevent stale-session loops, and test every protected role boundary. |
| 3 | Institution dashboard and settings | Planned | Verify institution context, settings, overview metrics, user management, and saved preferences use consistent data and permissions; remove duplicate requests and stale state. |
| 4 | Document lifecycle | In progress | Trace create/upload, bulk upload, validation, pending review, approval/rejection, edits, storage, and audit records. Make retries/idempotency safe and give users clear progress and errors. |
| 5 | Verification and tamper evidence | Planned | Trace public and authenticated verification, QR/link behavior, signatures/hashes, revocation, and audit evidence. Validate inputs and make invalid, revoked, and unavailable states unambiguous. |
| 6 | Billing and subscription | In progress | Verify plans, checkout/webhooks, trial/expiry, entitlements, invoices, and portal UI use one authoritative state; verify webhook authentication, idempotency, and failure recovery. |
| 7 | API/data contracts and security | In progress | Review schemas, validation, tenant isolation, database constraints/migrations, secrets, CORS/CSRF, rate limits, and error handling. Test cross-tenant access and malformed requests. |
| 8 | Speed and resilience | Planned | Measure real slow paths first. Reduce redundant requests and oversized bundles, add loading feedback, timeouts/retries where safe, and verify behavior under slow/offline/backend-restart conditions. Avoid caching private data across users/tenants. |
| 9 | Accessibility and visual consistency | Planned | Check keyboard-only use, focus order, labels, contrast, reduced motion, responsive layouts, and clear empty/loading/error/success states across portal modules. |
| 10 | Operations and release readiness | Planned | Verify CI gates, deployment configuration, migrations, backups/restore, monitoring/alerts, dependency updates, and rollback procedure. Document owners and operational steps. |

## Milestone log

### 2026-10-02 — Institution sidebar interaction (implementation in progress)

- Scope: desktop-only sidebar in `dvs-frontend/components/dashboard/DashboardSidebar.tsx` and compact overflow navigation in `DashboardOverflowMenu.tsx`.
- Intended behavior: retain a 72px icon rail; expand on mouse/pen hover or keyboard focus; let the navigation control pin/unpin its expanded state; preserve mobile navigation, active route state, and server-side role-filtered links; honor reduced-motion preferences.
- Acceptance checks: keyboard can reach and operate every destination and the pin control; collapsed links and overflow have accessible names; navigation remains usable at desktop widths; no horizontal overflow or regression in mobile navigation; lint, unit tests, and production build pass.
- Evidence: `npm.cmd run lint` passed; `npm.cmd test` passed (6 files, 27 tests); `npm.cmd run build` passed (Next.js 16.3.4); `npm.cmd exec -- playwright test e2e/institution-sidebar.spec.ts --project=chromium` passed (1 test); `git diff --check` passed. Commit `27eab89` is pushed to `main`. Production build reports the existing Next.js `middleware` convention deprecation warning. The unauthenticated GitHub Actions API returned 404 for this repository, so the remote run status could not be read from this environment.
- Follow-up: review mobile navigation at a narrow viewport and confirm the GitHub Actions run passes in the repository's Actions page before closing this milestone. Keep the middleware migration as a separate roadmap item.

### 2026-10-02 — Stale dashboard session recovery

- Finding: stale-while-revalidate correctly kept cached identity during temporary failures, but a definitive 401 during its background `/auth/me` refresh only cleared the auth service cache. The mounted dashboard provider could continue rendering the stale signed-in UI because it was not notified.
- Change: background revalidation now emits the existing auth-state event only after a confirmed unauthenticated result. Network errors and 5xx responses still preserve cached identity and do not trigger a logout.
- Regression coverage: `dvs-frontend/lib/__tests__/auth-session.test.ts` checks that a failed access-token refresh clears cached identity and notifies auth listeners, while the existing temporary-refresh-failure test confirms identity is preserved. `dvs-frontend/e2e/institution-sidebar.spec.ts` verifies the mounted institution dashboard reacts to that auth event by returning to login and preserves `/dashboard` as the safe `next` route.
- Evidence: `npm.cmd run lint` passed; `npm.cmd test` passed (6 files, 28 tests); `npm.cmd run build` passed; `npm.cmd exec -- playwright test e2e/institution-sidebar.spec.ts --project=chromium` passed (2 tests). Running the full unit suite concurrently with build/browser checks caused one 5-second timeout; a standalone rerun passed. The build still reports the existing Next.js `middleware` convention deprecation.
- Delivery: session service change is pushed in `1ca9226`; browser regression coverage and destination-preserving redirect are being delivered in the current follow-up. The unauthenticated GitHub Actions API returned 404 for the repository, so remote status is still unverified; inspect the run through the authenticated [Actions page](https://github.com/nabonyimanajospin/dvs/actions).
- Follow-up: continue tracing sign-in, logout, password recovery, and server-side role boundaries. Add equivalent redirect coverage for the admin provider when its login route supports consuming a safe `next` path.

### 2026-10-02 — Template module authorization alignment

- Finding: the template backend already restricted its APIs to institution admins and registrars, but the frontend had no `manage_templates` permission, no matching route rule, and no dashboard navigation entry. An auditor could open the client route directly and reach an unusable page that failed later at the API boundary.
- Change: added the template management permission for the same two roles, guarded the `/dashboard/templates` route prefix (including nested create/edit/generate routes), exposed the module in both desktop and mobile dashboard navigation, and added its sidebar icon. Backend role enforcement remains authoritative.
- Regression coverage: frontend permission tests cover allowed/denied roles and nested paths; Chromium verifies an auditor is redirected when opening the templates URL directly; backend route matrix verifies auditor requests are denied at `/api/v1/templates/`.
- Evidence: frontend lint passed; frontend unit tests passed (28 tests); production build passed; Chromium dashboard suite passed (3 tests); backend route matrix passed (70 tests); full backend suite passed (476 passed, 20 skipped). Backend tests emitted warnings for default local secret values and dependency deprecations; configure real secrets in deployment and track dependency updates separately.
- Follow-up: test the template module with both eligible plans and ineligible plans; verify the server-side subscription checks cover upload, field updates, generation, and job result retrieval. Continue auditing route permissions against API permissions.

### 2026-10-02 — Template entitlements and batch generation flow

- Findings: eligible registrars could not load the templates page because it called an admin-only billing endpoint; generation used a raw fetch that bypassed the shared authenticated/CSRF helper and read the wrong response envelope; job IDs were not bound to their owning institution; CSV upload was unbounded and accepted malformed/ambiguous input; job state exposed row-level details that could contain personal data.
- Changes: use one server-side entitlement check for template list/read/edit/upload/generation, including subscription period and paid-status checks when billing is enabled. The templates UI handles denied entitlements with role-aware upgrade guidance. Batch generation uses the shared authenticated API helper, scopes job polling to the owning institution, returns only safe aggregate job fields, bounds CSV input to 10 MB and 2,000 data rows, validates UTF-8 and unique non-empty headers, and restricts QR placement to supported values. Generation logs and job responses no longer include personal row details or raw exception messages.
- Regression coverage: backend tests cover plan allow/deny, expired paid subscriptions, cross-institution job access, safe job response fields, CSV size/encoding/header/row validation, and QR input. Chromium coverage exercises registrar generation and plan guidance.
- Evidence: full backend suite passed (491 passed, 20 skipped); focused template suite passed (15 passed); Ruff checks passed; frontend lint passed; frontend unit suite passed (28 tests); production build passed; Chromium dashboard suite passed (5 tests); `git diff --check` passed. Existing warnings include unsafe local default secrets, pytest-asyncio/passlib/pypdf deprecations, and the Next.js middleware convention deprecation. The authenticated GitHub Actions run status could not be read from this environment.
- Remaining design risk: batch job state and institution ownership remain process-local in-memory dictionaries. A server restart loses job progress, and multiple API workers do not share state. Move this to a persistent job store/queue with retention, retries, and idempotency before horizontal scaling.
- Follow-up: continue document issuance/review/storage lifecycle coverage; verify billing checkout and webhook idempotency/failure recovery; replace in-memory batch state before scaling. Do not mark document lifecycle or billing complete based on this template milestone alone.

### 2026-10-02 — Bulk document upload boundary hardening

- Finding: bulk CSV and ZIP files were read fully into application memory before their existing limits were checked. Invalid CSV bytes raised an unhandled decoding error, and unexpected per-row exceptions were returned verbatim to the caller and could expose internal database details.
- Changes: enforce a 2 MB CSV cap and the existing 100 MB ZIP cap while reading at most one byte beyond each limit; return a clear client error for invalid UTF-8; return a generic row failure for unexpected exceptions and log only the row number and exception type.
- Regression coverage: API tests cover oversized CSV and ZIP rejection and malformed UTF-8. Service tests verify unexpected exception text is absent from the response/logs and use a real SQLite session to verify a failed later row does not roll back an earlier successful row.
- Changes after initial finding: wrap each row in its own SQLAlchemy nested transaction; only count matched/new student profiles after that row succeeds. Require both CSV and PDF ZIP in the portal (matching the server contract), and show a persistent partial-success/failed-row summary so operators know successful records were already saved.
- Evidence: `python -m pytest tests/test_bulk_documents.py -q` passed (11 tests); full backend suite passed (496 passed, 20 skipped); targeted Ruff, frontend lint, frontend unit suite (28 tests), production build, and `git diff --check` passed. A local Chromium run rendered the preview and partial result with the expected saved/failed counts, but the Playwright process did not exit in the local reused `next dev` environment; treat browser check and remote CI status as unverified until the GitHub Actions run is inspected. Backend warns that local default secrets are weak; set real deployment secrets. Existing pytest-asyncio, passlib, pypdf, Vite, and Next middleware deprecations remain.
- Follow-up: ensure hosted Chromium CI completes and review document lifecycle flows beyond bulk registration (single issue, attach PDF, approval/signing, revocation/reissue, and verification). Keep this milestone in progress until the broader lifecycle is traced and checked.

### 2026-10-02 — Bulk row transaction and storage consistency

- Finding: the earlier bulk loop opened savepoints without using their context manager, then called `db.rollback()` on an individual row error. That rolled back prior successful rows while still reporting them as registered. Storage writes made before a row failure or during a dry run also survived database rollback.
- Changes: wrap each bulk row in a nested transaction and update row/student counters only after its savepoint succeeds. Track source and stamped object keys for bulk-created records; remove a failed row's objects, remove all preview objects after dry-run rollback, and remove staged objects if the final database commit fails. QR-stamp generation removes its own partial stamped object after a storage or hashing error. The bulk form now requires the CSV and ZIP files its API contract requires and explains partial completion and preserved successes.
- Regression coverage: a real SQLite transaction test proves a successful first row commits after a later row fails. Other tests check failed-row object cleanup, dry-run cleanup, commit-failure cleanup, generic safe error reporting, upload caps/encoding, empty CSV, duplicate normalized headers, and extra row fields.
- Evidence: full backend suite passed (502 passed, 20 skipped); focused bulk/storage tests passed (20 passed); targeted Ruff checks, frontend lint, frontend unit suite (28 tests), production build, and `git diff --check` passed. Local Chromium rendered the new partial-result summary, but the Playwright process did not exit in the reused local `next dev` environment; its pass status and the remote Actions result remain unverified. Default local deployment secrets and existing dependency/middleware deprecation warnings remain.
- Follow-up: check hosted Chromium CI for this flow, then continue single-document creation, attachment, approval/signature, revocation/reissue, and public verification end to end. Keep document lifecycle in progress.

## Handoff notes

- Start with the module and its existing tests; avoid broad rewrites that combine unrelated behavior.
- The roadmap is intentionally ordered by user flow and cross-module dependencies. If evidence changes the order, explain why in the milestone log and update the table.
- A milestone is complete only after implementation, focused checks, relevant regression checks, and evidence are recorded.
