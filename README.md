# DDVS — Digital Document Verification System

Institutions issue tamper-evident documents (a PDF stamped with a QR code and digitally signed); anyone can check them online.

Where the project stands, what is proven and what is not: **[docs/STATUS.md](docs/STATUS.md)**.

| Layer | Stack |
|-------|-------|
| Website | Next.js 16, React 19, TypeScript, Tailwind, Zod |
| API | FastAPI, Python 3.12, SQLAlchemy 2.1, Alembic, Pydantic 2 |
| Database | PostgreSQL 16 |
| Files | Local folder (development) or any S3-compatible bucket (production) |

---

## Repository layout

```
dvs/
├── dvs-frontend/     The website: public verification, institution dashboard, super-admin console, browser tests
├── dvs-backend/      The API: services, models, Alembic migrations, tests
├── scripts/          Setup and start/stop helpers for Windows, whole-journey and security checks
├── infra/            nginx configuration and backup/restore scripts (production)
├── docs/             Status, procedures, requirement coverage, endpoint inventory
├── .github/          CI (every check on each push) and Dependabot (monthly library updates)
└── prototype/        Early clickable design demo; not part of the product
```

A file-by-file map: [docs/REPO-MAP.md](docs/REPO-MAP.md).

---

## Run it on your own PC (Windows)

Use this after cloning on a new PC. The code is in the repository; **your data is not**: it lives in PostgreSQL and the
`dvs-backend\storage` folder on the PC that created it.

**1. Install these once**

| Program | Version | Where | Note |
|---|---|---|---|
| Git | any | https://git-scm.com/download/win | |
| Python | 3.12 | https://www.python.org/downloads/ | Another Python may stay the default; setup finds 3.12 with `py -3.12` |
| Node.js | 22 (LTS) or newer | https://nodejs.org/ | |
| PostgreSQL | 15 or newer (16 recommended) | https://www.postgresql.org/download/windows/ | Includes pgAdmin 4. Remember the `postgres` password; keep port 5432 |

**2. Get the code and set it up** (PowerShell)

```powershell
git clone https://github.com/nabonyimanajospin/dvs.git
cd dvs
.\scripts\setup.ps1 -Demo
```

The script asks for your PostgreSQL password, installs the packages (a few minutes the first time), writes
`dvs-backend\.env` with fresh random secrets, creates the `dvs` database, applies every migration and creates the
restricted database role. It prints the super-admin password once; write it down. `-Demo` adds demo institutions and
one demo document (`DTC-DIP-2026-000001`); leave it out for an empty system. If PowerShell refuses to run the script,
run `Set-ExecutionPolicy -Scope Process Bypass` first. Safe to run twice: an existing `.env` is kept (`-Force` writes a
new one and saves the old one as `.env.bak`).

**3. Start it**

```powershell
.\run-dev.bat
```

Open the address it shows (normally **http://localhost:3000**) and verify `DTC-DIP-2026-000001`.
To stop DDVS: `.\scripts\stop-all.ps1`. It stops only DDVS.

- **Port 3000 or 8000 already used by another program?** `run-dev.bat` picks the next free port (for example 3010),
  says so, and opens the right address. It never stops another program.
- **After pulling new code**, update your database before starting:
  `cd dvs-backend`, then `venv\Scripts\python.exe -m alembic upgrade head`.
- **On a phone on the same Wi-Fi:** `.\scripts\start-lan.ps1` (needs ports 3000 and 8000 free).
- **Docker instead:** copy `dvs-backend\.env.example` to `dvs-backend\.env`, fill the secrets, then
  `docker compose up --build`.
- **Problems:** [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) and [DATABASE.md](DATABASE.md).

### Signing in

| Who | Address | Account |
|---|---|---|
| Super admin | `/dvs-admin` | `admin@dvs.rw`; password = the `SUPER_ADMIN_PASSWORD` line in `dvs-backend\.env` |
| Institution staff | `/login` | Created when an institution is approved, or by its admin under **Users** |
| Holder (student) | `/student/login` | One-time code sent to the holder's email |

Forgot the super-admin password: [docs/BREAK_GLASS.md](docs/BREAK_GLASS.md). Passwords for the demo staff accounts are
random; set new ones from the console or with the break-glass procedure for the super admin.

### Where your data is

Everything you add is stored in the PostgreSQL database **`dvs`**: open pgAdmin 4 → Servers → PostgreSQL →
Databases → `dvs` → Schemas → public → Tables (for example `institutions`, `students`, `documents`,
`verification_logs`, `audit_logs`). PDFs, QR images and logos are in `dvs-backend\storage\`; the database keeps their
fingerprints. Look but do not edit by hand: a hand-edited signed document correctly shows as tampered.

---

## Portals

| Who | Sign in | After sign-in |
|-----|---------|---------------|
| Public | none | `/` · `/verify` · `/institutions` · `/trust` · `/register` (an institution applies) |
| Institution staff | `/login` | `/dashboard` (menu depends on the role) |
| Super admin | `/dvs-admin` | `/admin` (tabbed console) |
| Holder | `/student/login` | `/student/dashboard` |

**Roles:** `super_admin` · `institution_admin` · `registrar` · `auditor` (read-only)

---

## What the system does

### Issuing and verifying
- A document is registered **with its PDF**: the API stamps a QR code on it, then signs a frozen snapshot of the
  certified facts and the stamped file's fingerprint with the institution's own Ed25519 key.
- **Maker–checker:** a registrar submits (`pending_approval`); an institution admin approves, and only then is it signed.
- Check by **document number, QR code or link**: the page says **"This record is genuine"** and asks the checker to
  compare the paper, because a lookup cannot see the paper in their hand.
- Check by **PDF upload**: only the exact issued file is confirmed; an edited or re-saved copy is explained plainly.
- **Paper check:** type the name (and grade) printed on a paper; the answer is only yes or no. Catches a real QR code
  copied onto a fake paper.
- Outcomes: VERIFIED, TAMPERED, REVOKED, REPLACED, EXPIRED, DISPUTED, NOT FOUND. The full name, grades and
  PDF are never public: they open only with a one-time email code or the holder's PIN, and every new document needs one
  of the two.
- Revocation is requested by a registrar and decided by an institution admin; a correction is a **reissue**, and the
  old document shows **Replaced** with a link to the new one.

### Institution dashboard (`/dashboard`)
- 3-step issue wizard, bulk issuing and certificate templates, holders and their records, pending approvals
- Verification history (how each check was made), audit log, reports (PDF, Excel, CSV) and scheduled reports
- Signing-key page, devices and sessions, two-step sign-in, settings and logo, plan and billing, support messages

### Super-admin console (`/admin`)
- Institution lifecycle (pending, approved, suspended, archived), platform users, disputes, security alerts
- Audit log with chain check and export, system health, backups, maintenance mode, verifier access keys

### Integrity checks that run every day
- The audit log is a keyed hash chain; a daily anchor stored outside the database catches entries cut off the end.
- Every signed document must match an issuance entry in the audit trail, so a document signed outside DDVS (for
  example with a stolen signing key) is reported to the super admin.

### API
Base `/api/v1`; every response is `{ success, data, error, request_id }`. Live reference in development:
**http://localhost:8000/docs** (switched off in production). Full list: [docs/ENDPOINT-INVENTORY.md](docs/ENDPOINT-INVENTORY.md).

---

## Security in brief

HttpOnly session cookies (SameSite, Secure on HTTPS) with CSRF tokens · strict Content-Security-Policy with per-page
nonces and no framing · Argon2 password hashing, account lockout and per-address sign-in limits · short access tokens
with rotating refresh tokens (reuse cancels the session) · two-step sign-in with recovery codes · rate limits on every
public action · PDF uploads checked for active content · the app's database role cannot change the audit log.
Details: [SECURITY.md](SECURITY.md).

---

## Tests

```powershell
cd dvs-backend
venv\Scripts\python.exe -m pytest tests/      # database tests need TEST_DATABASE_URL (a database named *test)

cd dvs-frontend
npm run lint
npm test                                       # unit tests
npx playwright test                            # browser tests, desktop and phone
```

CI runs all of this on every push, against a real PostgreSQL, plus dependency scans, the production build, Docker
images and the whole production stack. Latest results: [docs/STATUS.md](docs/STATUS.md).

---

## Before production

Not done yet: a real server, domain and HTTPS; an email provider; an S3-compatible bucket; a backup-and-restore
rehearsal. Follow [DEPLOYMENT.md](DEPLOYMENT.md) and [PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md). Every schema
change goes through Alembic; never alter tables by hand.

---

## Further reading

| Document | Purpose |
|----------|---------|
| [docs/STATUS.md](docs/STATUS.md) | What is proven, with dates, and the next steps |
| [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) | Every known issue and its evidence |
| [docs/REQUIREMENTS-COVERAGE.md](docs/REQUIREMENTS-COVERAGE.md) | Each required screen and where it is |
| [SECURITY.md](SECURITY.md) | Security controls and production checklist |
| [DEPLOYMENT.md](DEPLOYMENT.md) · [PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md) · [RUNBOOK.md](RUNBOOK.md) | Production setup and day-to-day operation |
| [docs/OWNER-ACTIONS.md](docs/OWNER-ACTIONS.md) · [docs/PILOT-PLAN.md](docs/PILOT-PLAN.md) | What only the owner can do, and how to try DDVS with a first institution |
| [docs/DATA-RETENTION.md](docs/DATA-RETENTION.md) · [docs/BILLING-SOURCE-OF-TRUTH.md](docs/BILLING-SOURCE-OF-TRUTH.md) | Proposals waiting for a decision |
| [docs/MONITORING.md](docs/MONITORING.md) · [docs/INCIDENT-PLAYBOOK.md](docs/INCIDENT-PLAYBOOK.md) | Alerts, and what to do in an incident |
| [docs/BREAK_GLASS.md](docs/BREAK_GLASS.md) · [docs/BACKUP-RESTORE-DRILL.md](docs/BACKUP-RESTORE-DRILL.md) | Recovery procedures |
| [DATABASE.md](DATABASE.md) · [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Local database and fixes |
| [docs/USER-GUIDES.md](docs/USER-GUIDES.md) · [docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md) | Guides for each kind of user, and a demo walkthrough |
| [TechStack.md](TechStack.md) · [CONTRIBUTING.md](CONTRIBUTING.md) | Architecture and how to contribute |
| [dvs-backend/README.md](dvs-backend/README.md) · [dvs-frontend/README.md](dvs-frontend/README.md) | Developer notes for each half |
| [Future-Improvements.md](Future-Improvements.md) | Longer-term ideas |
