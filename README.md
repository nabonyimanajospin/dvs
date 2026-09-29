# DDVS — Digital Document Verification System

Application codebase for **DDVS**: institutions register tamper-evident documents (PDF + QR + digital signature); the public verifies authenticity online.

Desktop redesign: **[Figma AI prototype prompt](FIGMA_PROTOTYPE_PROMPT.md)**. Implementation priorities: **[System improvement plan](SYSTEM_IMPROVEMENT_PLAN.md)**. Validation for the login, billing and admin update: **[29 September 2026 checks](docs/CHANGE-VALIDATION-2026-09-29.md)**.

Current quality, security, and implementation status: **[Readiness review — 21 September 2026](docs/READINESS-2026-09-21.md)** and **[Tracker](ACHIEVEMENT_TRACKER.md)**. Production approval remains blocked by the findings and verification gates in that review. [Earlier project audit](docs/PROJECT-AUDIT.md) is retained as historical context.

| Layer | Stack |
|-------|--------|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind, Zod |
| Backend | FastAPI, Python 3.12, SQLAlchemy 2, Alembic, Pydantic v2 |
| Database | PostgreSQL (local dev or Docker) |
| Storage | Local filesystem (dev) or MinIO/S3 (production) |

---

## Repository layout

```
dvs-project/
├── dvs-frontend/     Next.js app (public verify + institution portal + admin)
├── dvs-backend/      FastAPI API + Alembic migrations
├── scripts/          PowerShell helpers (Windows local dev)
├── DATABASE.md       PostgreSQL setup & migrations
├── DEPLOYMENT.md     Production Docker / Nginx guide
├── SECURITY.md       Production security checklist
├── CONTRIBUTING.md   Dev setup and PR guidelines
├── docs/SYSTEM-AUDIT.md  Finding-by-finding audit status
├── TechStack.md      Architecture & engineering standards
└── Future-Improvements.md   Roadmap (living document)
```

---

## Quick start (Windows, local PostgreSQL)

### 1. Environment

```powershell
copy dvs-backend\.env.example dvs-backend\.env
copy dvs-frontend\.env.local.example dvs-frontend\.env.local
```

Edit `dvs-backend\.env` — set `DATABASE_URL`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`.

### 2. Database

See **[DATABASE.md](./DATABASE.md)** for creating the `dvs` database and running migrations.

```powershell
.\scripts\setup-db.ps1
```

### 3. Run both services

```powershell
.\scripts\start-all.ps1
```

Or separately:

| Script | URL |
|--------|-----|
| `.\scripts\start-backend.ps1` | http://localhost:8000 (API docs: `/docs`) |
| `.\scripts\start-frontend.ps1` | http://localhost:3000 |

If the browser shows **Internal Server Error**, run:

```powershell
.\scripts\restart-frontend.ps1
```

(Only one frontend dev server should run at a time.)

**Connection errors on login?** See **[docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md)**.

### 4. Docker alternative

```powershell
docker compose up --build
```

Same URLs: frontend **3000**, backend **8000**.

---

## Portals & URLs

| Who | Login | After login |
|-----|--------|-------------|
| **Public** | — | `/` · `/verify` · `/institutions` |
| **Institution staff** | `/login` | `/dashboard` (sidebar by role) |
| **Super admin** | `/dvs-admin` | `/admin` (tabbed console) |
| **Student holder** | `/student/login` | `/student/dashboard` |

**Roles:** `super_admin` · `institution_admin` · `registrar` · `auditor` (read-only audit)

---

## What the system does today

### Trust & verification
- Document registration **requires a PDF**; backend stamps QR + signs; verification trusts **stamped file hash** only
- Public verify by document ID or QR; outcomes: VERIFIED, TAMPERED, REVOKED, EXPIRED, DISPUTED, NOT FOUND
- Verification PIN (hashed) for detailed evidence unlock
- Maker–checker: registrar submits → `pending_approval` → admin approves → active

### Institution portal (`/dashboard`)
- Role-based **sidebar** navigation (`lib/permissions.ts`)
- **3-step document wizard:** holder → details → PDF & confirm
- Students/participants, bulk import, pending approvals, audit logs, verification analytics
- **Settings:** capability flags, evidence types, **logo upload** (PNG/JPEG/WebP) or URL
- **Plan & Billing** and **Support** tabs for institution admins
- **Onboarding checklist** for new institution admins (logo → participant → first document)
- Terms agreement + forced password change gates

### Super admin (`/admin`)
- Institution lifecycle (pending / approved / suspended)
- Platform users, disputes, audit logs + chain verify + CSV export
- Security alerts dashboard
- Auth via `AdminAuthProvider` in `app/admin/layout.tsx`; tabs sync to `?tab=`

### API
- Base: `/api/v1` · envelope: `{ success, data, error, request_id }`
- Groups: `/auth` · `/institutions` · `/documents` · `/students` · `/verification` · `/student-portal` · `/admin`
- Logo upload: `POST /institutions/settings/logo` · served at `/assets/logos/`

### Branding
- Platform mark: drop `ddvs-logo.png` in `dvs-frontend/public/brand/` (see that folder’s README)
- Institution logos: upload in Settings or URL; shown on verification results

---

## Backend venv (new machine)

Python venvs are not portable. On a new PC:

```powershell
cd dvs-backend
Remove-Item -Recurse -Force .\venv -ErrorAction SilentlyContinue
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
alembic upgrade head
```

Use `.\scripts\start-backend.ps1` instead of raw uvicorn (clean PowerShell output).

---

## Tests

```powershell
cd dvs-backend
pytest

cd dvs-frontend
npm run build
```

---

## Security before production

- Replace all default secrets in `.env`
- Set real SMTP for OTP and notifications
- Use HTTPS, Redis, and MinIO/S3 per **[DEPLOYMENT.md](./DEPLOYMENT.md)**
- Run Alembic for every schema change — never alter tables by hand

---

## Further reading

| Document | Purpose |
|----------|---------|
| [docs/SYSTEM-AUDIT.md](./docs/SYSTEM-AUDIT.md) | Finding-by-finding audit status (E/M/H) |
| [SECURITY.md](./SECURITY.md) | Production security checklist |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Dev setup and PR guidelines |
| [docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) | Local dev fixes |
| [DATABASE.md](./DATABASE.md) | Local PostgreSQL, migrations, backups |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Production compose, Nginx, hardening |
| [TechStack.md](./TechStack.md) | Architecture blueprint |
| [Future-Improvements.md](./Future-Improvements.md) | Roadmap & backlog |
| [dvs-backend/README.md](./dvs-backend/README.md) | API developer notes |
| [dvs-frontend/README.md](./dvs-frontend/README.md) | Frontend routes & conventions |
