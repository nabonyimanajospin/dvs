# START HERE NEXT SESSION

Last updated: 2026-10-05 after Templates trailing-slash cookie drop fix.

Branch: `fix/admin-sidebar-parity`.

---

## Done this session

- **P1** — NavLinks only probes `/student-portal/me` on `/student/*`. Holder 401s on staff pages no longer call `clearAccessToken`.
- **P1 harden** — After staff 401 + failed refresh, probe raw `/auth/me` before logout.
- **Login recovery** — `/login` probes cookies when cache is empty so a live session is not stuck on the form.
- **Templates root cause** — Collection routes used `"/"`; Next stripped the slash then FastAPI 307’d to `http://127.0.0.1:8000/...`, dropping cookies → false 401. Routes now use `""` (like documents); frontend calls `/templates`.
- **P2 / P4** — Shared collapsible hook; listed tsc noise cleared. **P3 skipped** (admin mobile chips).

---

## Manual verify

1. Restart backend if it did not auto-reload, hard-refresh the frontend.
2. Institution login → **Templates** → list or plan upgrade notice (not “Something went wrong”, not login).
3. Network: `GET /api/v1/templates` stays on the page origin (no hop to `127.0.0.1:8000`).
4. Real expiry still redirects with `reason=session_expired`.

---

## P3 — Admin mobile nav chips (WAIT FOR UX)

**Location:** `components/admin/AdminMobileNav.tsx` — optional overflow only after stakeholder feedback.

---

## Backlog

- **N1** — Commit when asked (`fix/admin-sidebar-parity` has uncommitted work).
- **N2** — Playwright: `npx playwright test e2e/institution-sidebar.spec.ts --project=chromium`
- **N3** — Next 16 middleware → proxy rename (dedicated migration later).
