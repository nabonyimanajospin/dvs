# DDVS Database — Local Setup (Windows)

PostgreSQL stores institutions, users, documents, students, audit logs, and verification history.

The app reads connection settings from **`dvs-backend/.env`**:

```ini
DATABASE_URL=postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/dvs
```

> **Version note:** Local Windows installs often use PostgreSQL **18**; Docker Compose uses **16**. Both work with DDVS.

---

## One-time setup

### 1. Start PostgreSQL

Windows **Services** → start **postgresql-x64-18** (or your installed version).

### 2. Create the database

In pgAdmin or `psql`:

```sql
CREATE DATABASE dvs;
```

Skip if `dvs` already exists.

### 3. Run migrations

```powershell
cd dvs-backend
alembic upgrade head
```

Or from project root:

```powershell
.\scripts\setup-db.ps1
```

---

## Run the application

**Recommended** (clean PowerShell output):

```powershell
cd scripts
.\start-all.ps1
```

| Script | Service |
|--------|---------|
| `.\start-backend.ps1` | API → http://127.0.0.1:8000 |
| `.\start-frontend.ps1` | Site → http://localhost:3000 |
| `.\restart-frontend.ps1` | Fix frontend 500 / stale `.next` cache |

Avoid raw `uvicorn` in PowerShell unless you pass `--no-use-colors` (otherwise ANSI garbage like `←[32m`).

Manual backend:

```powershell
cd dvs-backend
$env:NO_COLOR = "1"
uvicorn app.main:app --reload --port 8000 --no-use-colors
```

---

## What happens on startup

| Event | When |
|-------|------|
| Super-admin user created/ synced | First backend start (`SUPER_ADMIN_*` in `.env`) |
| Demo seed data | `ENV=development` only |
| `alembic upgrade head` | Production Docker entrypoint before API starts |

---

## Health check

```powershell
cd dvs-backend
python -c "from sqlalchemy import create_engine,text; from app.core.config import settings; e=create_engine(settings.DATABASE_URL); print(e.connect().execute(text('SELECT 1')).scalar())"
```

Should print `1`.

API: http://localhost:8000/health and http://localhost:8000/health/detailed

---

## Docker vs local

| Mode | Database host |
|------|----------------|
| **Local dev** (this guide) | `localhost:5432` in `.env` |
| **`docker compose up`** | Postgres container; see `docker-compose.yml` |
| **Production** | `docker-compose.prod.yml` + [DEPLOYMENT.md](./DEPLOYMENT.md) |

You do **not** need Docker for everyday Windows development if PostgreSQL is installed locally.

---

## Troubleshooting migrations

```powershell
cd dvs-backend
alembic heads          # expect ONE head
alembic upgrade head
```

**Multiple heads:** pull latest code — the migration chain is linear.

**Constraint already exists:** recent migrations are idempotent; if stuck, check `alembic_version` and logs.

---

## Backups (before pilot)

```powershell
pg_dump -U postgres -d dvs -F c -f dvs_backup.dump
```

Use pgAdmin **Backup** if `pg_dump` is not on PATH.

Production backup script: see [DEPLOYMENT.md](./DEPLOYMENT.md) § Database Backups.

---

## File storage (related)

Document PDFs and institution logos are **not** in PostgreSQL:

| Path (env) | Content |
|------------|---------|
| `UPLOAD_DIR` | Original PDFs |
| `STAMPED_DIR` | QR-stamped PDFs |
| `LOGO_DIR` | Institution logos (`/assets/logos/…`) |
| `QR_DIR` | QR PNG cache |

Back up `./storage` (or MinIO bucket) alongside the database.
