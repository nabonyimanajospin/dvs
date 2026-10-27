# DDVS — Digital Document Verification System

Application codebase for **DDVS**: institutions register tamper-evident documents (PDF + QR + digital signature); the public verifies authenticity online.

Where the project stands, what is proven and what is not: **[docs/STATUS.md](docs/STATUS.md)**. Older audits and plans are kept in [docs/archive](docs/archive/).

| Layer | Stack |
|-------|--------|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind, Zod |
| Backend | FastAPI, Python 3.12, SQLAlchemy 2, Alembic, Pydantic v2 |
| Database | PostgreSQL (local dev or Docker) |
| Storage | Local folder (dev) or any S3-compatible bucket (production) |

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

## Run it on your own PC (Windows) - starting from nothing

Use this after cloning on a new PC, or after deleting your copy. Everything the project needs is either in the repository or created by the setup script. Your documents and database are **not** in the repository: they live in PostgreSQL and the `dvs-backend\storage` folder on the PC that created them.

**1. Install these once**

| Program | Version | Where | Note |
|---|---|---|---|
| Git | any | https://git-scm.com/download/win | |
| Python | 3.12 | https://www.python.org/downloads/ | tick "Add python.exe to PATH" |
| Node.js | 20 or newer (LTS) | https://nodejs.org/ | |
| PostgreSQL | 15 or newer | https://www.postgresql.org/download/windows/ | remember the password you choose for the `postgres` user; keep the default port 5432 |

**2. Get the code and set it up** (open PowerShell)

```powershell
git clone https://github.com/nabonyimanajospin/dvs.git
cd dvs
.\scripts\setup.ps1 -Demo
```

The script asks for your PostgreSQL password, then installs the packages (a few minutes the first time), writes `dvs-backend\.env` with fresh random secrets, creates the database, applies every migration and creates the restricted database role. It prints the super admin password once; write it down. `-Demo` also adds demo institutions and one demo document (`RTB-DIP-2026-000001`) so you have something to look at. Leave `-Demo` out for an empty system. If PowerShell refuses to run the script, run `Set-ExecutionPolicy -Scope Process Bypass` first.

**3. Start it**

```powershell
.
un-dev.bat
```

Open **http://localhost:3000**. Try verifying `RTB-DIP-2026-000001` (demo data only). Staff sign in at `/login`; the super admin signs in at **/dvs-admin** with `admin@dvs.rw` and the password from step 2 (it is also the `SUPER_ADMIN_PASSWORD` line in `dvs-backend\.env`). To stop: `.\scripts\stop-all.ps1`.

**Something already uses port 3000 or 8000?** Nothing to do. `run-dev.bat` notices, uses the next free ports (for example 8010 and 3010), says so on screen and opens the right address in your browser. It never stops another program. `.\scripts\stop-all.ps1` stops only DDVS, so it is safe to run when other projects are open. (The phone mode, `start-lan.ps1`, still needs ports 3000 and 8000 free.)

**After you pull new code,** bring your own database up to date before starting: open PowerShell in the project folder, run `cd dvs-backend`, then run `venv\Scripts\python.exe -m alembic upgrade head`. A database that is behind the code shows errors on screens that use the newest tables.

**Try it on a phone on the same Wi-Fi:** `.\scripts\start-lan.ps1`.

**Docker instead:** `docker compose up --build` gives the same site on ports 3000 and 8000 (copy `dvs-backend\.env.example` to `dvs-backend\.env` and fill the secrets first).

**Setup again / problems:** `setup.ps1` is safe to run twice; it keeps an existing `.env` (use `-Force` to write a new one, the old one is saved as `.env.bak`). Other fixes are in [docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) and [DATABASE.md](./DATABASE.md).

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
- **How it works** screen: the eight steps from institution to audit record, with live figures
- Overview with a 30-day line chart, tamper alerts and a donut of how checks came out
- Document screen: details, **QR panel** (preview, download, regenerate), lifecycle timeline
- **Reports** as PDF, Excel or CSV, and **scheduled reports** emailed to a distribution list
- **Signing key** page, **Devices & sessions**, and a role **permission matrix**

### Super admin (`/admin`)
- Institution lifecycle (pending / approved / suspended)
- Platform users, disputes, audit logs + chain verify + CSV export
- Security alerts dashboard
- **System & health**: live health, backup status, maintenance mode, connected services, the policy in force, verifier access keys
- Institution search, per-institution statistics, and Excel/CSV export
- Auth via `AdminAuthProvider` in `app/admin/layout.tsx`; tabs sync to `?tab=`

### Where to read more
[Requirements coverage](docs/REQUIREMENTS-COVERAGE.md) (every required screen and where it is) ·
[Monitoring and alerts](docs/MONITORING.md) · [Incident playbook](docs/INCIDENT-PLAYBOOK.md)

### API
- Base: `/api/v1` · envelope: `{ success, data, error, request_id }`
- Groups: `/auth` · `/institutions` · `/documents` · `/students` · `/verification` · `/student-portal` · `/admin`
- Logo upload: `POST /institutions/settings/logo` · served at `/assets/logos/`

### Branding
- Platform mark: drop `ddvs-logo.png` in `dvs-frontend/public/brand/` (see that folder’s README)
- Institution logos: upload in Settings or URL; shown on verification results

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
