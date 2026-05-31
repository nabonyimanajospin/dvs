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

