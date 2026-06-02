# DVS Project (Production Codebase)

This folder contains the production implementation track for DVS.

## Structure
- dvs-frontend: Next.js frontend
- dvs-backend: FastAPI backend
- TechStack.md: architecture and engineering standards
- docker-compose.yml: local multi-service runtime (PostgreSQL + backend + frontend)

## Quick Start (Local)
1. Copy environment templates.

   Backend:
   - copy dvs-backend/.env.example to dvs-backend/.env

   Frontend:
   - copy dvs-frontend/.env.local.example to dvs-frontend/.env.local

2. Start with Docker compose:

   docker compose up --build

3. Open services:
- Frontend: http://localhost:3000
- Backend docs: http://localhost:8000/docs
- Health check: http://localhost:8000/health

## Current Scope
This initial code slice includes:
- Auth login endpoint and JWT issuance
- Institution onboarding request endpoint
- Super-admin approval/suspension endpoints
- Institution user creation endpoint
- Document registration with grade/class and optional PDF hashing
- Public verification endpoint with rate limiting and logs
- Audit log writing for sensitive actions
- Alembic migration scaffolding and starter backend tests
- Explicit API response contracts and lightweight API-envelope tests

## Important
- Replace default secrets before any internet deployment.
- Move file storage to S3-compatible storage before scale.
- Use Alembic for every schema change and avoid direct table mutation.

WHEN THIS PROJECT GETS MOVED TO THE OTHER PC, BCZ VENV IS NOT PORTABLE, THIS MUST BE RAN:
--------------------------------------------------------------

cd "C:\Users\FH Technology Ltd\Desktop\DVS\dvs-project\dvs-backend"

deactivate
Remove-Item -Recurse -Force .\venv

py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
pip install -r requirements.txt

python -m uvicorn app.main:app --reload --port 8000

ON THE BROWSER, THE ADMIN
--------------------------

http://localhost:3000/dvs-admin


EASY RUN
--------
cd "C:\Users\FH Technology Ltd\Desktop\DVS\dvs-project\dvs-backend"
.\venv\Scripts\Activate.ps1
alembic upgrade head
python -m uvicorn app.main:app --reload --port 8000

For frontend:

cd "C:\Users\FH Technology Ltd\Desktop\DVS\dvs-project\dvs-frontend"
npm run dev

For any css issue;

cd "C:\Users\FH Technology Ltd\Desktop\DVS\dvs-project\dvs-frontend"
rmdir /s /q .next && npm run dev









Now here is the full ordered list of everything to build, from most important to least, for the other AI to do one group at a time. Give them one group at a time, not all at once:

GROUP 1 — Security hardening (most critical)

Move JWT tokens from localStorage to httpOnly cookies

Add security headers middleware to FastAPI (X-Content-Type-Options, X-Frame-Options, Strict-Transport-Security, Content-Security-Policy)

Add per-institution signing keys — each institution gets its own key pair stored encrypted in the database, used for signing their documents instead of the global key

Add input sanitization on all text fields backend-side (strip HTML/script tags)

GROUP 2 — Storage & reliability

Replace local file storage with MinIO (self-hosted S3-compatible) — add a storage service abstraction so switching to AWS S3 later is one config change

Add database automated backup script

Add Redis for rate limiting (replace InMemoryRateLimiter and LoginRateLimiter with Redis-backed versions) — keep the in-memory ones as fallback if Redis is not configured

GROUP 3 — Observability & monitoring

Add Sentry error tracking (backend and frontend) — pure addition, just needs a DSN config

Add structured logging with request IDs already in place (upgrade print/logger calls to structured JSON logs)

Add a /health/detailed endpoint that checks database connectivity, storage, and Redis

Add admin email alerts when: login brute force is triggered, a TAMPERED document is detected, verification rate limit is hit repeatedly from same IP

GROUP 4 — Frontend UX improvements

Replace all inline error/success messages with toast notifications (non-blocking, appear top-right, auto-dismiss)

Add skeleton loading screens instead of plain "Loading..." text

Make all tables mobile-responsive (horizontal scroll on small screens is already there but needs improvement)

Add a confirmation dialog component (replace all window.confirm() calls which look unprofessional)

GROUP 5 — Auditability & institutional trust

Add audit log export as CSV for super admin

Add per-institution audit log view for institution admins (they see only their own actions)

Add admin alert dashboard section showing: failed logins today, tampered documents detected, rate limit hits

Add institution onboarding agreement — when an institution is approved, they must accept a legal terms document before their account is activated

GROUP 6 — API & future expansion

Add public verification API with API key authentication — third parties (employers, government) can verify documents programmatically without using the UI

Add webhook support — institutions can register a webhook URL and receive a POST when one of their documents is verified

Add OpenAPI documentation improvements — descriptions, examples, and tags already exist but need completion

Add document search API for institutions with filters (by year, type, status, grade)

GROUP 7 — CI/CD & deployment hardening

Add GitHub Actions workflow for: run tests on every push, build Docker images, check for secrets accidentally committed

Add automated database migration on container startup

Harden Nginx config (rate limiting at proxy level, gzip, cache headers for static assets)

Add docker-compose health checks so containers wait for database to be ready before starting

My assurance to you:

Every single item above is a pure addition or improvement. Not one of them requires changing the existing working logic. The database schema additions will all use nullable columns or new tables — existing data is never touched. The storage change uses an abstraction layer so the current local storage keeps working until MinIO is ready. The Redis change keeps in-memory as fallback.

Bring the results of each group back to me and I will inspect every file before you commit. That is the right way to do this — one group at a time, reviewed properly.