# START HERE NEXT SESSION

Last updated: 2026-10-08 after Module 8 (audit log integrity).

Branch: `fix/admin-sidebar-parity`.

---

## Done this session

- **Module 8** — Runtime role `dvs_app` is NOSUPERUSER with SELECT+INSERT only on `audit_logs`. UPDATE/DELETE/TRUNCATE are revoked and fail-closed at boot. `repair_audit_chain.py` deleted. Standalone verify script calls the production HMAC verifier only.

---

## Manual verify

1. Backend must be running as `dvs_app` (`DATABASE_URL`), not `postgres`. Superuser URL is `MIGRATION_DATABASE_URL` for Alembic only.
2. Super-admin: `GET /api/v1/admin/audit-logs/verify-chain` returns 200 (currently `ok: false` at id=1 on this local DB — see KNOWN_ISSUES 15; that is detection, not a broken endpoint).
3. Direct SQL as the app role: UPDATE/DELETE/TRUNCATE on `audit_logs` must be `InsufficientPrivilege`.

---

## Backlog

- **N0 (scheduled)** — Fix `tests/conftest.py` so the `db` fixture is a real Postgres session (`KNOWN_ISSUES.md` item 13). Until then, product proof is live HTTP only.
- **N4 (scheduled)** — Two-ledger billing (`KNOWN_ISSUES.md` item 14): decide whether `institutions` trial columns or `institution_subscriptions` is the source of truth. Not a sync fix.
- **N5 (Module 8)** — Verifier accepts pipe era + optional `AUDIT_HMAC_LEGACY_KEYS` (verify-only). Local DB needs legacy key in env for 16 Sep rows; production envs document their own retired keys. Module 8 can close after you sign off grants + verifier behavior.
- **N1** — Commit when asked. Hardening 1–5 on origin (`7660bd2`, `f9b04a3`); Modules 6–8 uncommitted until asked.
- **N2** — Playwright: `npx playwright test e2e/institution-sidebar.spec.ts --project=chromium`
- **N3** — Next 16 middleware → proxy rename (dedicated migration later).
