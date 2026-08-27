# DDVS Frontend (Next.js 16 / React 19)

Public verification site, institution portal, student portal, and super-admin console.

## Local run

```powershell
npm install
copy .env.local.example .env.local
npm run dev
```

Default: **http://localhost:3000** (`PORT=3000` is set by `scripts/start-frontend.ps1`).

If you see Internal Server Error after code changes, from project root:

```powershell
.\scripts\restart-frontend.ps1
```

Production build: `npm run build` then `npm start`.

---

## Environment

| Variable | Example |
|----------|---------|
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000/api/v1` |

Cookies: `access_token` and `refresh_token` are **httpOnly** (JavaScript cannot read them).  
`csrf_token` is **not** httpOnly — the browser must read it to send the `X-CSRF-Token` header (double-submit CSRF). All API calls use `credentials: "include"`.

---

## App structure

```
app/
├── page.tsx                    Landing
├── verify/                     Public verification
├── institutions/               Public directory
├── register/                   Institution signup request
├── login/                      Institution staff login
├── dvs-admin/                  Super-admin login
├── admin/                      Super-admin console (+ layout auth guard)
├── dashboard/                  Institution portal (+ sidebar layout)
└── student/                    Student holder portal
components/
├── BrandLogo.tsx               Platform DDVS mark (/public/brand/)
├── InstitutionLogo.tsx         Institution logo with fallback initials
├── dashboard/
│   ├── DashboardSidebar.tsx    Role-filtered nav (desktop)
│   ├── DashboardMobileNav.tsx  Role-filtered nav (mobile)
│   └── OnboardingChecklist.tsx First-run setup for admins
lib/
├── permissions.ts              RBAC matrix + sidebar items
├── dashboard-auth.tsx          Institution portal auth + gates
├── admin-auth.tsx              Super-admin auth gate
├── services/                   API wrappers
└── schemas/                    Zod form schemas
```

---

## Routes

### Public
| Path | Purpose |
|------|---------|
| `/` | Landing |
| `/verify` | Verify by ID or upload PDF |
| `/verify/[documentId]` | Verification result |
| `/institutions` | Approved institutions list |
| `/trust` | Trust & security (verification controls and limits) |
| `/register` | Request institution onboarding |

### Institution portal (`/dashboard/*`)
Middleware + `DashboardAuthProvider` + `DashboardRoleGuard`.

| Path | Who |
|------|-----|
| `/dashboard` | All institution roles — stats, onboarding checklist |
| `/dashboard/documents` | List / filter / paginate |
| `/dashboard/documents/new` | **3-step wizard** (holder → details → PDF) |
| `/dashboard/documents/bulk` | Bulk register (CSV metadata + ZIP of PDFs) |
| `/dashboard/documents/pending` | Admin — approve/reject |
| `/dashboard/students` | Participants registry |
| `/dashboard/students/new`, `/bulk` | Add / import |
| `/dashboard/verifications` | Analytics (not auditor) |
| `/dashboard/audit-logs` | Audit trail |
| `/dashboard/users` | Admin — team users |
| `/dashboard/settings` | Admin — branding, **logo upload**, capabilities |
| `/dashboard/billing` | Admin — Plan & Billing |
| `/dashboard/support` | Admin — messages to platform support |
| `/dashboard/terms` | Legal agreement |
| `/dashboard/change-password` | Password change |

Navigation is driven by `DASHBOARD_NAV_ITEMS` in `lib/permissions.ts` — auditors only see overview, documents, and audit logs.

### Super admin
| Path | Purpose |
|------|---------|
| `/dvs-admin` | Login (non–institution users rejected) |
| `/admin?tab=…` | Tabbed console: overview, pending, approved, suspended, disputes, audit, users |
| `/admin/institutions/[id]` | Institution detail |

### Student portal
| Path | Purpose |
|------|---------|
| `/student/login` | OTP email login |
| `/student/dashboard` | Holder’s documents |

---

## Conventions

- **Auth:** httpOnly access/refresh cookies; readable `csrf_token`; no tokens in `localStorage`
- **Permissions:** `lib/permissions.ts` — single source for route rules and sidebar
- **Forms:** Zod schemas in `lib/schemas/` where validated
- **API:** `lib/api.ts` — `apiFetch` / `apiFetchWithAuth`; asset URLs via `lib/assets.ts` (`BACKEND_ORIGIN` + `/assets/logos/…`)
- **Toasts:** `lib/toast.ts` + `components/Toast.tsx`
- **Loading:** `loading.tsx` and skeleton components per area

---

## Platform branding

Add **`public/brand/ddvs-logo.png`** (transparent PNG). `BrandLogo` falls back to a “D” badge if missing. See `public/brand/README.md`.
