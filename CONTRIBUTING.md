# Contributing to DDVS

Thank you for improving DDVS. Follow these steps to keep changes safe and reviewable.

## Prerequisites

- Python 3.12
- Node.js 22 (the version CI and the Docker image use)
- PostgreSQL 16 (local or Docker)

## Backend setup

```powershell
cd dvs-backend
py -3.12 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
copy .env.example .env
alembic upgrade head
pytest tests/ -v
```

## Frontend setup

```powershell
cd dvs-frontend
npm install
copy .env.local.example .env.local
npm run lint
npm run build
```

## Development workflow

1. Create a feature branch from `develop` or `main`.
2. Make focused changes — one concern per commit/PR when possible.
3. Run tests before opening a PR:
   - Backend: `pytest tests/ -v`
   - Frontend: `npm run lint && npm run build`
4. Update docs when you change env vars, ports, or run commands.

## Code conventions

- **Backend:** endpoints → services → models. Use the standard API envelope (`success`, `data`, `error`).
- **Frontend:** use `lib/api.ts` for HTTP, `lib/api-types.ts` for shared types, Zod for form validation.
- **User-facing errors:** plain language only — no URLs or dev jargon on public pages (`lib/user-facing-errors.ts`).

## Pull requests

- Describe what changed and why.
- Include a short test plan (what you clicked or ran).
- Do not commit secrets, `.env` files, or personal `Running.txt`.

## Questions

See `README.md`, `TechStack.md`, and `docs/TROUBLESHOOTING.md`.
