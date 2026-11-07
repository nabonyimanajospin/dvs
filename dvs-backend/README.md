# DDVS Backend (FastAPI)

REST API for document registration, verification, institution management, and platform administration.

## Quick start

```powershell
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
alembic upgrade head
```

Run (prefer project script for clean console output):

```powershell
..\scripts\start-backend.ps1
```

Or manually:

```powershell
$env:NO_COLOR = "1"
uvicorn app.main:app --reload --port 8000 --no-use-colors
```

- **OpenAPI:** http://localhost:8000/docs  
- **Health:** http://localhost:8000/health  
- **Detailed health:** http://localhost:8000/health/detailed  

On first startup, the super-admin user is seeded from `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` in `.env`.

---

## Environment (`.env`)

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | PostgreSQL connection (`postgresql+psycopg://…`) |
| `SECRET_KEY` | JWT signing |
| `VERIFY_BASE_URL` | Base URL embedded in QR codes |
| `UPLOAD_DIR` | Original PDFs |
| `STAMPED_DIR` | Stamped PDFs (not publicly mounted) |
| `QR_DIR` | QR PNG cache |
| `LOGO_DIR` | Institution logos (served at `/assets/logos/`) |
| `SIGNING_KEY_PASSWORD` | Encrypts per-institution signing keys |
| `SMTP_*` | Email (OTP, notifications) |
| `REDIS_URL` | Optional; rate limiting falls back to in-memory |
| `MINIO_*` | Optional S3-compatible storage |

See `.env.example` for the full list.

---

## API layout

**Prefix:** `/api/v1`  
**Response envelope:** `{ "success", "data", "error", "request_id" }`

| Router | Highlights |
|--------|------------|
| `/auth` | login, refresh, logout, me, change-password |
| `/institutions` | request, agree-terms, settings, **POST /settings/logo**, users |
| `/documents` | create (multipart PDF), bulk, list, stats, approve, revoke, dispute, download |
| `/students` | CRUD, bulk import, academic records |
| `/verification` | public verify, OTP, verify-file, QR, PDF |
| `/student-portal` | student OTP session, documents |
| `/admin` | institutions lifecycle, audit, disputes, security alerts, users |

**Static mounts (non-sensitive assets only):**
- `/assets/qr` — QR images  
- `/assets/logos` — institution branding  

Stamped PDFs are served only via authenticated download endpoints.

---

## Architecture

```
app/
├── api/v1/endpoints/    Route handlers (thin)
├── services/            Business logic
├── models/              SQLAlchemy models
├── schemas/             Pydantic request/response
├── core/                config, security, database, exceptions
└── middleware/          request ID, CSRF, security headers
```

- Handlers delegate to **services**; no fat controllers  
- **Alembic** for all schema changes: `alembic revision --autogenerate -m "…"` then `alembic upgrade head`  
- **Audit logs** for sensitive actions; hash-chained integrity for admin verification  

---

## Document flow (summary)

1. Registrar/admin uploads PDF + metadata → `create_document_record`
2. PDF stamped with QR; Ed25519 signature over stamped bytes
3. Registrar submissions → `pending_approval` until admin approves
4. Public verify checks stamped hash, signature, status, expiry

---

## Tests

```powershell
pytest
```

About 1,230 tests cover verification, maker–checker, auth, and the hardened controls. The database tests need
`TEST_DATABASE_URL` pointing at a database whose name ends in `test`; without it they are skipped. See `docs/STATUS.md` for the latest results.

---

## Migrations

```powershell
alembic heads          # must show one head
alembic upgrade head
alembic history
```

Initial migration chain lives in `alembic/versions/`. Never edit applied migrations in production — add a new revision.
