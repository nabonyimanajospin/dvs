# DDVS improvement plan

Updated: 29 September 2026. The immediate design priority is below; the numbered implementation backlog follows. A completed code change is not evidence that a live deployment has been upgraded or tested.

## Start here: improve the look, layout and navigation

Use [FIGMA_PROTOTYPE_PROMPT.md](FIGMA_PROTOTYPE_PROMPT.md) as the ready-to-copy brief for Figma AI. It describes DDVS without requiring access to this repository. It includes the desktop design system, all role-specific workspaces, billing/document states and ten connected prototype journeys.

Complete these design steps in this order:

1. [ ] **Establish the visual foundation.** Keep the DDVS blue identity; define semantic colors, typography, spacing, table density, icons and reusable controls. Create editable components instead of individually styling every page.
2. [ ] **Organize the workspace.** Design the public header, institution sidebar and grouped platform-admin sidebar. Keep the current modules and role restrictions. Give every page a clear title, current location and primary action.
3. [ ] **Make access understandable.** Finish institution/admin login, MFA, password recovery, mandatory password change, terms and session retry screens. Show the difference between incorrect credentials, expired sessions and an unavailable server.
4. [ ] **Finish the daily credential journey.** Design overview, holder selection, three-step upload, approval queue, document details and public verification using the same sample record. Make status and next action obvious at each step.
5. [ ] **Make billing readable.** Put current access, usage and dates first. Separate payment awaiting review from paid access. Show plan intervals, configured payment instructions, rejection reasons, receipts and renewal dates consistently.
6. [ ] **Finish administration.** Connect institution review/detail, global document actions, staff resets, payment review, announcements and the read-only support snapshot. Use reasons and clear confirmations for sensitive actions.
7. [ ] **Complete secondary modules.** Apply the same components to holders/academic records, bulk upload, templates, settings, audit, support, security and the holder portal.
8. [ ] **Review the desktop prototype.** Walk all ten journeys at 1440 px and check 1366 px layouts. Fix overflow, dead ends, inconsistent labels and missing loading/error/empty states. Test keyboard navigation and dialog focus.
9. [ ] **Implement in small slices.** Map the design components to the existing frontend, then integrate one complete journey at a time with the real API. Reuse permission and billing services; do not copy prototype mock rules into production.

**Design acceptance:** all roles have a presentation start point; each finished navigation item works; the same document/payment keeps the same state across screens; the interface uses one component system. Before releasing the redesign, complete the login, billing and deployment checks below.

## Changes in this update

- The super-admin workspace now uses grouped desktop sidebar navigation and a mobile section selector, shared with institution detail pages. The crowded horizontal tab bar is removed; browser back/forward follows the selected section.
- Admin overview figures appear before security diagnostics, with consistent interface typography and more usable content width. The shared site header has a stable height, and short pages no longer gain extra blank space from nested full-viewport heights.
- The Next.js development indicator shown as unstyled "Issue" controls below the footer is disabled through the supported framework setting. Compile/runtime error reporting remains enabled. Tailwind now also scans shared UI in `lib`.
- Login checks use the normal request timeout and refresh an expired access session. Connection failures show a retry screen instead of clearing the session or caching a logout for five minutes. Old session requests cannot overwrite a newer login.
- Both login screens accept authenticator/recovery codes when the server requests MFA. Staff and holder CSRF cookies are selected by the API route. Admin session expiry returns to the admin login.
- The frontend middleware passes its content security policy to Next so framework hydration scripts receive the nonce. Previously only the custom layout script received it, which could leave production pages visible but unresponsive.
- Admin password resets revoke refresh sessions and outstanding reset links, invalidate older access tokens, and require a new password. A separate database flag preserves the session cutoff timestamp.
- Global document approval/revocation uses the shared document service. Approval requires a reason and retains institution checks, billing checks, source-file integrity, credential snapshots, signing, audit, and cache invalidation.
- Manual payment claims retain the selected monthly/annual interval. Confirmation creates a billing record and a finite paid period. Repeated confirmation of the same reference does not extend access again; same-plan renewal preserves unused time.
- Subscription activation synchronizes institution access; expiry no longer silently restores the expired plan. Trial/subscription reminder changes use the transactional email outbox.
- Billing pages use server-provided payment details and distinguish pending claims, rejected claims, trial status, and subscriptions. The placeholder payment number was removed. Pending claims refresh automatically.
- Institution detail navigation and Next route parameters are repaired. Admins can open an audited, read-only support snapshot with a reason. This is **not a full impersonated institution dashboard** and does not issue staff credentials.
- Admins can publish, expire, and withdraw in-app announcements. Institution dashboards refresh them periodically. This update does not send broadcast email.

## Apply the database changes before running the updated server

Back up the database using the existing deployment procedure. In the backend environment, run:

```powershell
cd dvs-backend
alembic upgrade head
alembic current
```

The new migrations form one chain: `20260929_0002` (announcements), `20260929_0003` (payment-claim interval), `20260929_0004` (mandatory password-change flag). Restart the API and frontend after migrating. These migrations have not been applied to your live database by this coding session.

## 1. Make login reliable on the actual site — highest priority

**Why:** Users cannot use any other improvement if signing in is inconsistent.

- [ ] Apply this update and record which host is used: localhost, a LAN address, or the public HTTPS domain. Use one host consistently; avoid switching between localhost and 127.0.0.1 during a session.
- [ ] Confirm the frontend `/api/v1` rewrite reaches the running API and that `COOKIE_DOMAIN`, HTTPS cookie flags, and proxy configuration match the real hostname.
- [ ] Exercise institution admin, registrar, auditor, super admin, and holder sign-in. Record the route, time, request ID and visible error for a failure; never record passwords, codes, or cookie values.
- [ ] Keep a session open until its access cookie expires. Reload a protected page and confirm that refresh restores access without another password prompt.
- [ ] Check slow connections, temporary API outages, browser back/forward, multiple tabs, logout, and simultaneous staff/holder sessions.
- [ ] Complete the MFA path with a wrong code, valid code, recovery code, and expired challenge. Add backend proof of challenge replay rejection, rate limiting, and recovery-code consumption under concurrency.
- [ ] Check Google sign-in on the deployed domain with the configured Google client. A button must only appear usable when the service is configured.

**Done when:** these journeys pass in desktop and mobile browsers against a real staging API. Controlled API browser tests are useful but do not prove real cookie, database, SMTP, or Google configuration.

## 2. Make account recovery predictable

- [ ] Verify a super admin reset signs out old sessions and forces the affected institution user to choose a new password.
- [ ] Bring the institution-admin team-reset endpoint onto the same recovery service. It still has a separate implementation and a best-effort email thread; avoid maintaining two password-reset rules.
- [ ] Test SMTP failure/retry and expired/single-use reset links. Show delivery failures to operators through the outbox.
- [ ] Make password change, refresh revocation, reset-link invalidation, and audit one transaction across every recovery path.

**Done when:** a user can recover without account deletion; failed delivery is visible and retryable; old credentials cannot regain access.

## 3. Use one billing policy for all issuance paths

- [ ] Document the exact trial policy, paid-plan monthly limits, complimentary grants, grace period, and renewal rules. Distinguish document submission from document issuance so maker-checker approval does not double-charge quota.
- [ ] Replace legacy institution/subscription reconciliation during reads with explicit, audited state transitions and a one-time reconciliation job.
- [ ] Compare normal issuance, pending approval, bulk upload, template generation, reissue, and super-admin approval against the same policy.
- [ ] Prove the last available document/user slot cannot be consumed twice using PostgreSQL concurrency tests. SQLite/mocked tests do not establish row-lock behavior.
- [ ] Decide whether overage is supported. Current pricing copy mentions per-document overage while enforcement can block at the limit; align the contract and interface.

**Done when:** the same account has the same access and remaining quota everywhere; parallel requests cannot exceed an enforced limit.

## 4. Finish payment reconciliation and finance reporting

- [ ] Configure the real recipient and payment instructions, and verify them in the institution billing screen.
- [ ] Capture the purchased price/interval at claim submission rather than recalculating from a catalog that can change before confirmation.
- [ ] Add database-enforced payment/event uniqueness and prove duplicate-reference handling across different institutions and simultaneous administrators. Unify the older manual-payment route with the confirmation service.
- [ ] Test provider signatures, wrong amount/currency, duplicate and delayed webhooks, failed checkout, browser-return retries, refunds, and cancellations using provider test mode.
- [ ] Repair the finance summary: it currently totals at most 500 records and labels the result USD even when entries are RWF. Aggregate the full ledger by currency; never sum unlike currencies.
- [ ] Display expected amount, interval and receipt evidence directly in the admin confirmation dialog; distinguish complimentary grants from money received.

**Done when:** every paid period has a traceable receipt, repeated events are harmless, and totals reconcile to actual receipts in each currency.

## 5. Prove automatic jobs actually run

- [ ] Verify the scheduler and outbox worker start in the deployed process model. Assign responsibility if multiple API workers are running.
- [ ] Test trial pause/resume, extension, 80% quota notice, 30/60-day notices, expiry, paid renewal reminders, and complimentary-grant expiry with a controlled clock.
- [ ] Add an operator view for last job run, queued/retrying/failed emails, and exhausted delivery retries.
- [ ] Make missed runs recover on the next run without duplicate notices or duplicate state transitions.

**Done when:** restarting the server or losing SMTP temporarily does not lose a required transition or notification.

## 6. Simplify the institution workflow

- [ ] Review onboarding, terms acceptance, password change, adding a holder, uploading a PDF, approval, verification, revocation, and renewal as one continuous journey.
- [ ] Use one primary action per screen and explain why a disabled action is unavailable.
- [ ] Replace remaining silent failures and false empty states with a visible explanation and retry action.
- [ ] Preserve form input after errors; prevent duplicate submissions; refresh affected counts and lists after success.
- [ ] Check mobile overflow, keyboard focus, dialog escape/return focus, contrast, and accessible field labels.

**Done when:** a new institution can issue and verify its first document without verbal instructions.

## 7. Finish admin operations

- [ ] Review institution approval, needs-info, suspension, reactivation, archival and deletion end to end, including delivery feedback for status emails.
- [ ] Add consistent pagination/filtering and action-specific refresh to the remaining global lists.
- [ ] Validate announcements with live institution sessions, expiry, and withdrawal. Add per-user read receipts only if operationally needed.
- [ ] If a full "view as institution" dashboard is needed beyond the read-only snapshot, implement a scoped, time-limited support session with an explicit banner, audit trail, entry/exit actions, and server-enforced write restrictions. Do not replace the admin session with a user's password/session.

**Done when:** support issues can be diagnosed from the console and every sensitive change has an attributable audit record.

## 8. Keep data structure and migrations consistent

- [ ] Rehearse migrations on an empty PostgreSQL database and a representative backup.
- [ ] Run `alembic check` as a required check and correct model/migration drift.
- [ ] Add explicit constraints for payment references, valid billing intervals, tenant ownership, and state transitions after reviewing existing data.
- [ ] Use schemas for API payloads, services for business transactions, and thin endpoints. Avoid new overlapping billing/recovery implementations.

**Done when:** migrations and models agree, upgrades preserve existing documents, and invalid relationships fail at the database boundary.

## 9. Restore a trustworthy test baseline

- [ ] Resolve the six pre-existing backend failures reproduced from the untouched commit: health app-name expectation; super-admin forced-recovery mock; invalid/excessive Content-Length checks; two detailed-health database/pool mocks.
- [ ] Separate mocked service tests from PostgreSQL, Redis, PDF, storage, and SMTP integration tests. The current shared database fixture patches PostgreSQL engine creation and is not proof of a real database run.
- [ ] Run exact dependency installs, backend tests, frontend unit tests, lint, TypeScript, production build, and browser tests in CI.
- [ ] Add negative role/tenant tests for every new administrative operation, then extend the existing endpoint permission matrix.

**Done when:** CI passes without ignored errors and reports integration skips as missing evidence.

## 10. Validate document trust and storage failures

- [ ] Run real-PDF issuance, signature verification, source/stamped-file tampering, expiry, revocation, dispute, and reissue tests.
- [ ] Verify old and new credential-snapshot versions and historical signing keys after upgrade.
- [ ] Test storage failure and database rollback together; prove staged files are cleaned up and no partly issued credential becomes public.

**Done when:** the public verdict remains correct after every lifecycle action and failure.

## 11. Add operational visibility and recovery proof

- [ ] Monitor API health, failed login/refresh, payment fulfillment, scheduler delay, outbox failures, and database/storage capacity without exposing sensitive metrics publicly.
- [ ] Perform a restore rehearsal for database, documents, signing keys, and audit keys together. Verify old documents after recovery.
- [ ] Record rollback steps, on-call ownership, secret rotation, and payment-reconciliation procedures.

**Done when:** an operator can detect, diagnose, recover, and explain a failure using documented evidence.

## 12. Release a small pilot, then expand

- [ ] Run the complete journey with a few real institution testers in staging.
- [ ] Track login failures, time to first issuance, support requests, payment confusion, and failed background jobs.
- [ ] Fix the highest-friction verified problem before adding more features.

**Done when:** agreed pilot acceptance criteria pass and the remaining risks are explicitly recorded. A Git push alone is not deployment or production approval.

## Verification for this update

Final command results are recorded in [docs/CHANGE-VALIDATION-2026-09-29.md](docs/CHANGE-VALIDATION-2026-09-29.md). Keep this plan as the ordered backlog; update checkboxes only when the stated completion evidence exists.
