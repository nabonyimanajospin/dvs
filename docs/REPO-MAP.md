# What is in this repository

Last reviewed: 2026-10-27. "Needed to run" means the product breaks without it.

## The product (needed to run)
| Path | What it is |
|------|------------|
| `dvs-backend/` | The API (FastAPI): accounts, documents, signing, audit log, billing, background jobs, database migrations, tests |
| `dvs-frontend/` | The website (Next.js): public verification, institution dashboard, admin console, browser tests |
| `docker-compose.prod.yml` | The production stack: database, redis, backend, frontend, nginx. Object storage is an outside S3-compatible bucket |
| `infra/` | The nginx configuration and the backup / restore scripts |
| `.env.production.example` | Every setting a production server needs, with explanations |

## Used to build, check and operate it
| Path | What it is |
|------|------------|
| `.github/` | CI: runs every check on each push (tests, security scans, browser tests, images, the whole production stack) |
| `docker-compose.yml` | The development stack |
| `docker-compose.ci.yml` | Used only by CI: the production stack without nginx, plus a small test storage server |
| `scripts/` | `setup.ps1` (first-time setup on a new PC), start/stop helpers, `e2e_business_flow.py` (the whole journey, 18 steps), `security_probe.py` (attacks the running system from outside), `stack_smoke_test.py`, `verify_load.py` (load test), `inventory-endpoints.py`, `fetch_jobs.py` (reads CI results) |
| `verify_deployment.py` | Run after a deployment to check the configuration and security posture (see RUNBOOK) |
| `run-dev.bat` | Starts the app on your PC |

## Documentation
| Path | What it is |
|------|------------|
| `README.md`, `DEPLOYMENT.md`, `RUNBOOK.md`, `SECURITY.md`, `PRODUCTION_CHECKLIST.md`, `DATABASE.md`, `TechStack.md`, `CONTRIBUTING.md` | The documents to keep current |
| `docs/STATUS.md` | What has been proven and what has not (no percentages) |
| `docs/REQUIREMENTS-COVERAGE.md` | Each module and screen from the project requirements, where to find it, and where the system deliberately differs |
| `docs/MONITORING.md`, `docs/INCIDENT-PLAYBOOK.md` | What watches the system and how alerts reach a person; what to do in the first ten minutes of an incident |
| `docs/BREAK_GLASS.md`, `docs/BACKUP-RESTORE-DRILL.md`, `docs/PROXY-TRUST-CHAIN.md` | Recovery and operations procedures |
| `docs/guider.md` | The long product guide and design reference |
| `docs/archive/` | Old plans and reports, kept for history only |

## Optional
| Path | What it is | Advice |
|------|------------|--------|
| `prototype/` | A clickable demo (Vite, no server, about 80 files) that was the design target; `docs/guider.md` refers to it | **Not needed to run the product** and nothing builds from it. Keep it as a sales/presentation demo, or move it to its own repository when you want a cleaner product repository |
| `Future-Improvements.md` | A long wish list | Fine to keep; archive it if it stops being updated |
| `dvs-backend/scripts/load_test.py`, `scripts/load_test.py`, `scripts/locustfile.py`, `scripts/container_smoke_test.py` | Older, weaker checks, replaced by `scripts/verify_load.py` and `scripts/stack_smoke_test.py` | Safe to remove once you no longer want them for reference |

Never commit: `.env` files, `venv/`, `node_modules/`, `storage/`, `backups/`, logs, `*.db`, test output. They are already ignored.
