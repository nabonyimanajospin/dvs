# DDVS platform logo

Place your official logo here:

| File | Use |
|------|-----|
| **`ddvs-logo.png`** | Recommended — transparent PNG, ~200–400px wide |
| `ddvs-logo.svg` | Optional — update `components/BrandLogo.tsx` to prefer SVG |

## Where it appears

- Site header (`components/BrandLogo.tsx` → `app/layout.tsx`)
- Super-admin login (`/dvs-admin`)
- Falls back to a blue **D** badge + **DDVS** wordmark if the file is missing

## Institution logos (separate)

Institution branding is **not** this folder. Institution admins upload their logo in:

**Dashboard → Settings & Logo** (stored on the API at `/assets/logos/`).

## After adding the file

Restart the frontend if it was already running, then hard-refresh the browser (`Ctrl + Shift + R`).
