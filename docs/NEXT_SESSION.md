# START HERE NEXT SESSION

Last updated: 2026-10-08 after 9.1 was committed with the Module 8 docs and report scripts.

Branch: `fix/admin-sidebar-parity`.

---

## Done this session

- **Modules 6–8** committed as `3fd70d8` (templates/bulk, billing entitlements, audit grants + verifier). Not merged to `main`.
- **Module 8 closed** after current-era scratch drill (20 `write_audit_log` rows). Tail truncation = KNOWN_ISSUES 16. Key-holder / tamper-evident ≠ tamper-proof = KNOWN_ISSUES 17.

---

## Manual verify

1. Backend runtime is `dvs_app` (`DATABASE_URL`). Superuser is `MIGRATION_DATABASE_URL` only.
2. Super-admin `GET /api/v1/admin/audit-logs/verify-chain`: this local DB without legacy keys is `ok: false` at id 94 (`integrity_ok` false). With opt-in `AUDIT_HMAC_LEGACY_KEYS`, expect `integrity_ok: true`, `protected_ok: false`, `ok: false` (legacy rows). Fresh current-HMAC-only DBs: all three true.
3. Direct SQL as the app role: UPDATE/DELETE/TRUNCATE on `audit_logs` must be `InsufficientPrivilege`.

---

## Backlog

- **N0 (scheduled)** — Fix `tests/conftest.py` so the `db` fixture is a real Postgres session (`KNOWN_ISSUES.md` item 13). Until then, product proof is live HTTP only.
- **N4 (scheduled)** — Two-ledger billing (`KNOWN_ISSUES.md` item 14). Not a sync fix.
- **N5 (closed)** — Module 8 closed. Remaining audit work is KNOWN_ISSUES 16 (external head-hash) and 17 (key-holder boundary). Not part of Module 9.
- **N1** — M6–M8 on origin-bound branch as `3fd70d8`. 9.1 (three-state audit chain UI), KNOWN_ISSUES 15–17, this file, `report_audit_state.py`, and `report_archived_verify.py` are committed with 9.1. `playwright-report` stays out. The current-era drill script is still local and uncommitted. Do not merge to `main` unless asked.
- **N2** — Playwright: `npx playwright test e2e/institution-sidebar.spec.ts --project=chromium`
- **N3** — Next 16 middleware → proxy rename (dedicated migration later).
- **N6** — Module 9: 9.1 committed. 9.3 verdict approved (ISSUER_ARCHIVED amber after tamper/revocation; Archive button still held until live proof). Then 9.2, 9.4, 9.5, 9.6. Proposal first where a change touches product behavior.
