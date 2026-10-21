# DDVS status

This is the one place that says what has been proven. It deliberately has no percentage.
An item moves to "Proven" only when someone ran it and wrote down the date and result.
Older readiness reports are in [archive](archive/).

Last reviewed: 2026-10-21

## Proven
| Item | Evidence |
|------|----------|
| Lint (`ruff check app`) | passes, 2026-10-21 |
| Backend tests | 766 passed, 234 skipped locally (skipped ones need PostgreSQL) |
| Postgres integration tests and migrations | run in CI; confirm the latest run is green |
| Frontend lint, unit tests, build | run in CI |
| Institution sidebar in a browser | run in CI (1 spec) |

## Not yet proven
| Item | What proves it |
|------|----------------|
| Production compose (`docker-compose.prod.yml`) starts and serves | Deploy to a Linux host with a test domain; note what broke |
| Backup and restore | Run `infra/backup/backup.sh` then `restore_drill.sh`; record time and result in `docs/BACKUP-RESTORE-DRILL.md` |
| Full browser flows in CI | All Playwright specs pass in CI (13 of 14 are not run there yet) |
| Dependency vulnerabilities | `pip-audit` and `npm audit` clean or triaged in CI |
| Load | k6 run against staging: verify by ID, login, 100-document batch |
| Real email delivery | Staging click-through with a real SMTP account |
| Super-admin MFA recovery | Recovery codes shipped and the break-glass procedure ([BREAK_GLASS.md](BREAK_GLASS.md)) rehearsed |

## Known operating limits
- Run a single backend instance. The scheduler and background threads run inside the web process, so a second instance would run jobs twice.
