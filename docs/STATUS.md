# DDVS status

This is the one place that says what has been proven. It deliberately has no percentage.
An item moves to "Proven" only when someone ran it and wrote down the date and result.
Older readiness reports are in [archive](archive/).

Last reviewed: 2026-10-21

## Proven
| Item | Evidence |
|------|----------|
| Lint (`ruff check app`) | passes, 2026-10-21 |
| Backend tests against a real PostgreSQL | 1000 passed, 0 skipped, 78% line coverage, 2026-10-21 (CI enforces a 75% floor) |
| Frontend lint, unit tests, production build | 113 unit tests pass, build succeeds on Next 16.4.2, 2026-10-21 |
| All 14 browser specs, desktop and phone | 96 passed, 12 skipped by design (desktop-only checks on phone), run the way CI runs them (production build), 2026-10-21 |
| Known-vulnerable dependencies | `pip-audit` and `npm audit --omit=dev` clean on 2026-10-21 apart from the one accepted item below; CI repeats both on every push |

## Accepted risk
- **python-jose PYSEC-2026-4298** (no fixed release). It needs an asymmetric public key used as an HMAC secret with no algorithm restriction. DDVS verifies every token with one fixed algorithm and the server secret (`app/core/security.py`), so it is not exploitable here. It is ignored by ID in CI with that reason written next to it. Re-check when a fixed release appears or if python-jose is replaced.

## Not yet proven
| Item | What proves it |
|------|----------------|
| CI green on GitHub with the new checks | Push the branch and read the run (browser tests, audits, coverage, image scan are new) |
| Production compose (`docker-compose.prod.yml`) starts and serves | Deploy to a Linux host with a test domain; note what broke |
| Backup and restore | Run `infra/backup/backup.sh` then `restore_drill.sh`; record time and result in `docs/BACKUP-RESTORE-DRILL.md` |
| Load | k6 run against staging: verify by ID, login, 100-document batch |
| Real email delivery | Staging click-through with a real SMTP account |
| Super-admin MFA recovery | Recovery codes shipped and the break-glass procedure ([BREAK_GLASS.md](BREAK_GLASS.md)) rehearsed |

## Known operating limits
- Run a single backend instance. The scheduler and background threads run inside the web process, so a second instance would run jobs twice.
