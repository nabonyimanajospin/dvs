# DDVS status

This is the one place that says what has been proven. It deliberately has no percentage.
An item moves to "Proven" only when someone ran it and wrote down the date and result.
Older readiness reports are in [archive](archive/).

Last reviewed: 2026-10-21

## Proven
| Item | Evidence |
|------|----------|
| Lint (`ruff check app`) | passes, 2026-10-21 |
| Backend tests against a real PostgreSQL | 1008 passed, 0 skipped, 79% line coverage, 2026-10-21 (CI enforces a 75% floor) |
| Frontend lint, unit tests, production build | 113 unit tests pass, build succeeds on Next 16.4.2, 2026-10-21 |
| All 14 browser specs, desktop and phone | 96 passed, 12 skipped by design (desktop-only checks on phone), run the way CI runs them (production build), 2026-10-21 |
| Production images build and the stack is checked in CI | `stack-smoke` job starts the production Docker Compose stack and runs `scripts/stack_smoke_test.py` (new 2026-10-21; confirm green on GitHub). Found and fixed on the way: the backend image lacked the `scripts` folder its own start-up needs, MinIO's health check used a tool the image may not have, and the backend trusted forwarded headers from any address |
| Audit trail cut-off detection and no duplicate background jobs | Daily anchor check (`app/services/audit_anchor.py`) and a database lock per job (`scheduler.py`), covered by `tests/test_audit_anchor.py` and `tests/test_scheduler_lock.py`, 2026-10-21. On the dev database it reports an old break at audit entry 94 (written 22 September, when hashing changed), not something new |
| Known-vulnerable dependencies | `pip-audit` and `npm audit --omit=dev` clean on 2026-10-21 apart from the one accepted item below; CI repeats both on every push |

| Institution decision emails survive a mail outage | Approve, reject, request-info, suspend and reactivate queue their email in the same transaction as the decision; the outbox retries 3 times; SMTP has a 15 s timeout; tests in `tests/test_institution_emails.py`, 2026-10-21 |
| Super-admin MFA recovery | Ten single-use recovery codes at enrolment, accepted at the second step, audited, plus the break-glass script and [BREAK_GLASS.md](BREAK_GLASS.md); covered by `tests/test_mfa.py` and `tests/test_break_glass.py` |

| Payments reach institutions' screens | The four billing details (company name, tax number, MoMo number, bank account) are now forwarded by the production compose file (they were not); until real values are set institutions are told payment instructions are not available yet |

## Accepted risk
- **python-jose PYSEC-2026-4298** (no fixed release). It needs an asymmetric public key used as an HMAC secret with no algorithm restriction. DDVS verifies every token with one fixed algorithm and the server secret (`app/core/security.py`), so it is not exploitable here. It is ignored by ID in CI with that reason written next to it. Re-check when a fixed release appears or if python-jose is replaced.

## Not yet proven
| Item | What proves it |
|------|----------------|
| CI green on GitHub with the new checks | Push the branch and read the run (browser tests, audits, coverage, image scan are new) |
| Production compose on a real host with a real domain and TLS | Deploy to a Linux host with a test domain; note what broke (the compose stack itself is checked in CI without TLS) |
| Backup and restore | Run `infra/backup/backup.sh` then `restore_drill.sh`; record time and result in `docs/BACKUP-RESTORE-DRILL.md` |
| Load (local baseline only) | On this PC, 10 users at a time for 20 s gave about 47 requests/s, 0 errors, median 79-93 ms, 95th percentile 530-560 ms: not representative (low memory, dev setup). Run `scripts/verify_load.py` against staging (budget: verify by ID p95 under 300 ms; the script exits 1 when missed). Login and 100-document batch still need their own runs. The older `load_test.py` and `locustfile.py` are not real load tests (in-process, wrong endpoint, demo users that do not exist) |
| Super-admin MFA requirement on a real instance | Built and tested (2026-10-21): `REQUIRE_SUPER_ADMIN_MFA`, on by default in the production stack, never locks anyone out. Still to do: rehearse recovery codes and `--reset-mfa` once on the real server |
| Other direct-send emails (welcome, revoked/disputed notices, support alerts, bulk notices) | Move to the outbox one at a time |
| Real email delivery | Staging click-through with a real SMTP account |

## Known operating limits
- Background jobs run inside the web process, but each takes a database lock, so a second backend copy skips a job that another copy is running. One instance is still the simple, recommended setup. The scheduler and background threads run inside the web process, so a second instance would run jobs twice.
