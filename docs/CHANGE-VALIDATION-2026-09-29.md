# DDVS login, billing, admin and design update: validation

Date: 29 September 2026. Baseline commit: `ee953dc`.

## Scope

This update repairs login/session recovery and MFA UI, aligns manual billing confirmation with subscription periods, adds audited admin operations, and supplies a desktop redesign brief. The design brief is a specification for Figma AI; this session did not create a Figma file or apply a complete visual redesign to the application.

- [Ready-to-copy Figma AI prompt](archive/FIGMA_PROTOTYPE_PROMPT.md)
- [Ordered design and implementation plan](archive/SYSTEM_IMPROVEMENT_PLAN.md)

## Results

| Check | Result | What it establishes |
|---|---|---|
| Frontend `npm ci --no-audit --no-fund` | Passed | The checked-in dependency lockfile installs. |
| Frontend `npm test` | 27 passed across 6 files | Includes refresh recovery, transient failure, stale session response and MFA challenge regressions. |
| Frontend `npm run lint` | Passed | ESLint checks pass. |
| Frontend `npx tsc --noEmit` | Passed | TypeScript checks pass. |
| Frontend `npm run build` | Passed | Production compilation and route generation pass. |
| Auth browser tests | 6 passed | Desktop and mobile viewport tests against the production frontend with controlled API responses. |
| Full backend suite | 455 passed, 20 skipped, 6 failed | Includes 9 new persisted-state tests for admin operations and billing. The six failures also occur on the untouched baseline. |
| Additional CSRF module run | 7 passed | Includes four new cases for simultaneous staff and holder cookies, added after the full-suite run. |
| `alembic heads` | One head: `20260929_0004` | The three new migrations form one ordered chain. |
| Offline migration SQL | Passed | `alembic upgrade 20260929_0001:head --sql` produces PostgreSQL upgrade SQL. No live upgrade was performed. |
| `git diff --check` | Passed | No patch whitespace errors. |

The frontend build reports the existing Next middleware convention and standalone-start warnings. The test tools also report dependency deprecations. These warnings do not make the six backend failures passing checks.

## Browser coverage and limits

`dvs-frontend/e2e/auth-recovery.spec.ts` checks:

1. The admin login form reaches MFA, reports a wrong code, and reaches the console after a valid code.
2. A refresh-only cookie reaches the protected page and recovers the access session before displaying the console.
3. A temporary API failure displays a session retry screen, stays on the protected route, and recovers when the API responds again.

Each runs on desktop and a mobile viewport. The retry and MFA journeys also check horizontal overflow. These tests exercise production page hydration with the content security policy enabled. The API is intercepted by Playwright: they do **not** establish real MFA replay protection, database behavior, cookie/domain configuration, provider login, or actual payment processing.

To repeat locally after a production build, from `dvs-frontend`:

```powershell
$env:PLAYWRIGHT_CHANNEL = 'msedge'
npx playwright test --config playwright.auth.config.ts
```

Microsoft Edge was already installed on this workstation. On another machine, use an installed supported browser channel or install Playwright's Chromium and omit the environment override. Port 3100 must be available for the test-owned frontend server.

## Backend coverage and existing failures

New SQLite persisted-state regressions check password reset/session revocation, forced password-change enforcement, protected admin targets, audit failure rollback, announcement visibility/expiry/withdrawal, endpoint permissions, read-only support snapshots, payment interval/ledger creation, duplicate confirmation, renewal and expiry reconciliation. SQLite does not prove PostgreSQL row locking or concurrent quota/payment safety.

The untouched `ee953dc` source was exported to a separate temporary directory and tested with the same Python environment. It produced **446 passed, 20 skipped, 6 failed**. The same six tests fail in the updated full-suite run:

- `tests/test_api_envelope.py::test_health_endpoint_includes_request_id_header`
- `tests/test_audit_repairs.py::test_seed_super_admin_forced_recovery_revokes_sessions`
- `tests/test_audit_repairs.py::test_invalid_content_length_header_returns_400`
- `tests/test_audit_repairs.py::test_excessive_content_length_header_returns_413`
- `tests/test_health.py::test_detailed_health_ok_when_database_and_storage_available`
- `tests/test_health.py::test_detailed_health_returns_503_when_database_unavailable`

These remain open. They involve the health app-name expectation, forced-recovery setup, Content-Length checks, and detailed-health database/pool mocks. Their presence on the baseline is comparison evidence, not a decision that the associated behavior is acceptable. Repair and rerun them before relying on a green release gate.

Existing document-service unit fixtures now provide the institution query/row lock and isolate billing where those tests only model document storage or snapshots. Separate persisted-state billing tests exercise the entitlement changes; the fixture adjustments do not disable production billing checks.

## Deployment work still required

The migration chain adds announcements (`20260929_0002`), the selected payment-claim interval (`20260929_0003`), and the mandatory password-change flag (`20260929_0004`). Back up the deployed database, rehearse the upgrade, then run `alembic upgrade head` in the backend environment before starting this code.

No live database migration, payment, broadcast email, production account operation or deployment was performed. Real staging verification still needs PostgreSQL, storage, SMTP/outbox, scheduled jobs, provider callbacks, Google sign-in and the deployed hostname/cookie configuration. Follow the improvement plan for those checks and the remaining visual implementation.

## Follow-up: footer controls and super-admin appearance

The supplied screenshot showed the Next.js development indicator (the unstyled "0 / 1 Issue" and close controls) below the DDVS footer. The current production build did not reproduce that development-only UI. The framework's supported `devIndicators: false` setting now removes the toolbar in development too; compile/runtime errors still surface. The preceding CSP repair permits development styles and framework hydration scripts. No CSS rule was added to hide application errors.

The admin console now shares a grouped sidebar across its sections and institution details, with a labeled section selector on narrow screens. The active section comes from the URL, including back/forward navigation. Overview totals appear before security diagnostics; admin headings use the interface font. The shared header has a defined height, the root layout fills the viewport without adding trailing space, and Tailwind includes shared UI in `lib`.

Follow-up checks: production build, TypeScript, lint and all 27 frontend unit tests passed. The expanded browser suite passed **10 tests**, covering the existing authentication journeys plus admin section navigation/history and footer styling/end-of-page geometry on desktop and mobile. Manual visual checks also covered 1440 px, 1366 px and 390 px widths. These browser checks use controlled API responses, not a production account.

- [Super-admin desktop preview](visuals/admin-desktop-2026-09-29.png) — illustrative counts and mocked API data.
- [Footer preview](visuals/footer-2026-09-29.png) — the page ends at the styled footer, with no stray controls underneath.

Restart the frontend after updating `next.config.mjs`, then refresh the browser. A deployed site needs the updated frontend build. This follow-up changes the frontend only and requires no additional database migration beyond those listed above.
