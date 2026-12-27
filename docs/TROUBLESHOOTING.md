# DDVS Troubleshooting

## "We could not connect to DDVS" on login or verify

This means the browser could not reach the backend API.

1. Confirm **two** PowerShell windows are open (backend + frontend).
2. Open http://127.0.0.1:8000/docs — if this fails, start the backend:
   ```powershell
   cd dvs-project
   .\scripts\start-backend.ps1
   ```
3. Open http://127.0.0.1:3000 — if this fails, start the frontend:
   ```powershell
   .\scripts\start-frontend.ps1
   ```
4. Prefer **one** address and stick to it (`http://127.0.0.1:3000` or `http://localhost:3000`). Mixing them can confuse cookies on older builds; current app proxies `/api/v1` same-origin so both should work after a frontend restart.
5. Hard refresh: **Ctrl + Shift + R**.

## Admin/institution sign-in shows “Signing in…” then returns to the form

Login succeeded, but the session cookie was not visible to the Next.js page (common when the site used `localhost` and the API used `127.0.0.1`).

1. Restart the frontend so `next.config.mjs` rewrites load.
2. Hard refresh and try again.
3. Open DevTools → Application → Cookies and confirm `access_token` exists for the **same host** as the address bar.

## Wrong password vs connection error

| Message | Meaning |
|---------|---------|
| "Invalid email or password" | Backend is reachable; credentials are wrong |
| "DDVS could not reach its server…" | Backend is not running or blocked |

Demo institution login on a new database: `admin@dtc.example.com`. Its password is random and is shown **once** in the backend log at the first start
(look for `password logged once only`). An older database keeps the demo accounts it was created with.  
Super admin: `admin@dvs.rw` / value of `SUPER_ADMIN_PASSWORD` in `dvs-backend\.env`

## Port already in use

```powershell
cd dvs-project
.\scripts\stop-all.ps1
.\scripts\start-all.ps1
```

## Pages unstyled or Internal Server Error

```powershell
cd dvs-project
.\scripts\restart-frontend.ps1
```

Or manually:

```powershell
cd dvs-frontend
Remove-Item -Recurse -Force .next
npm run dev
```

## After phone / LAN testing

Reset env to PC mode and restart both services:

```powershell
.\scripts\start-pc-env.ps1
.\scripts\start-all.ps1
```

## Database connection errors

See `DATABASE.md`. Ensure PostgreSQL is running and `DATABASE_URL` in `dvs-backend\.env` is correct.

Run migrations:

```powershell
cd dvs-backend
.\venv\Scripts\Activate.ps1
alembic upgrade head
```

## CSRF / session expired

Refresh the page and sign in again. This can happen if cookies were cleared mid-session.

## Still stuck?

1. Check backend window for Python tracebacks.
2. Check frontend window for Next.js errors.
3. Open browser DevTools → Network tab and look for failed requests to port 8000.

---

## Speed tips

| Symptom | Fix |
|---------|-----|
| Dashboard feels slow on first click | Make sure backend is running — first API call waits for server |
| Navigation slow between dashboard pages | Should be instant after login (auth cached 5–10 min). Hard refresh clears cache |
| Verify spinner hangs | Backend must be up; timeout is ~25 seconds then shows an error |
| Home page slow to show stats | Stats load after the page paints (by design) — should not block clicks |
| Phone testing slower than PC | LAN mode adds network hop — switch back with `.\scripts\start-pc-env.ps1` |

**Production speed:** enable `REDIS_URL` in backend `.env` for verify caching and rate limits at scale.

---

## Mobile speed (important — ~50% of users)

| What we optimized | Effect |
|-------------------|--------|
| Fonts via `next/font` (not Google `@import`) | Page paints faster on 3G/4G |
| Dashboard sidebar skipped on phones | One less API hook on every dashboard view |
| Route prefetch on mobile nav | Next dashboard tab opens faster |
| `touch-action: manipulation` | Taps feel instant (no 300ms delay) |
| No backdrop-blur on small screens | Smoother scrolling in the header |
| Auth stale-while-revalidate | Navigation without waiting for `/auth/me` |

**Testing on your phone (same Wi-Fi):**

```powershell
cd dvs-project
.\scripts\start-lan.ps1
```

Use the URL shown in the PowerShell window on your phone — not `localhost`.

When finished, switch back to PC mode:

```powershell
.\scripts\start-pc-env.ps1
.\scripts\start-all.ps1
```
