# DDVS status

This is the one place that says what has been proven. It deliberately has no percentage.
An item moves to "Proven" only when someone ran it and wrote down the date and result.
Older audits and readiness reports were removed on 2026-11-07; they remain in the git history.

Last reviewed: 2026-12-27. Everything in the first table was run on that day, on one laptop (Windows 11, 8 GB, no Docker), on branch `feature/production-readiness`.

## Proven on 2026-12-27
| Item | Evidence |
|------|----------|
| Backend tests on a real PostgreSQL 16 | 1446 unit tests and 153 integration tests pass; 87% line coverage (CI floor 75%). Lint passes; `alembic check` finds no difference |
| Frontend | 161 unit tests, lint, types and the production build pass |
| Browser tests against the production build, desktop and phone | All 194 pass and 20 are skipped by design. None needed a retry |
| Public checks show only masked details | For verified, revoked, replaced, expired and disputed results, the answer has no full name, grade or PDF until a one-time code or PIN is given (`tests/test_public_details_are_masked.py`). A new document needs a holder email or a PIN. An old one with neither still verifies, with its signature and PDF unchanged |
| Checkers' internet addresses | Not sent to holders; the same test file proves it |
| Uploading documents and matching them to people | Used with real files, on a PC and at phone size, in **Match certificates** and **Saved batch**: a new person, two people with one name, a misspelled name, a photo, a damaged file and a person without an email. Each run issued the 7 good documents and left out the damaged one. 200 documents through the website: 14.8 s to match (all 200 to the right person), 50.4 s to issue, none failed. Not yet tried by institution staff, on a slow connection or on a production server |
| Whole business journey and the two security scripts | `e2e_business_flow.py` and `security_probe.py` pass against a running copy |
| Known-vulnerable packages | The CI command for Python reports nothing beyond the accepted items below; `npm audit --omit=dev` reports 0 |
| Backup and restore, on this PC | Encrypted backup made and uploaded to a local S3 test server in 52 s, then restored into a new, empty PostgreSQL from that copy alone: 20 of 20 documents verify, 20 of 20 PDFs open, staff can sign in, the audit chain is whole. Details: [BACKUP-RESTORE-DRILL.md](BACKUP-RESTORE-DRILL.md) |
| Alerts | Redis, file storage, a stuck email and an old backup were each broken and repaired: each gave one alert and one "Fixed" message, to a local test address |
| nginx with a domain from one setting | nginx 1.28 started with an invented domain: certificate proof file, redirect to HTTPS, website, API, sign-in limit. `docker compose config` accepts the filled example file |
| French and Kinyarwanda | Public pages, sign-in and the holder portal. The Kinyarwanda has not been read by a native speaker |

### Speed on the laptop (not a production result)
The request limit was lifted on a throwaway copy, so every request did real work.

| Measured | Result | Budget |
|----------|--------|--------|
| Verify by ID, one person | 95th percentile 32 ms | 300 ms: met |
| Verify by ID, 10 people at once | 45.5 requests/s, median 172 ms, 95th percentile 516 ms | 300 ms: **not met on this laptop** |
| Sign-in | median 198 ms, slowest 520 ms | none set |
| 100 documents | 11.9 s to read and match, 34.8 s to sign and issue | none set |

The older figures (47 requests/s, 95th percentile 530 to 560 ms) are withdrawn: the script counted requests refused by the limit as fast answers.

## Proven earlier
| Item | Evidence |
|------|----------|
| Lint (`ruff check app`) | passes, 2026-11-07 |
| Backend tests against a real PostgreSQL | 1227 passed, 0 failed, 0 skipped, 2026-11-07, on a freshly set-up PC (PostgreSQL 16, separate `dvs_test` database). Earlier: 1167 passed, 80.1% line coverage, 2026-10-27 (CI enforces a 75% floor) |
| Frontend lint, types and unit tests | 132 unit tests pass, lint and `tsc` clean, 2026-11-07. (The production build is not run locally; CI builds it on every push) |
| Verify-page browser specs (paper check, replaced and re-saved documents, phone widths) | 34 passed on desktop and phone sizes in installed Chrome, 2026-11-07 |
| Browser specs, desktop and phone | 2026-10-27, against the dev server on a slow PC: 104 passed, 15 skipped by design (desktop-only checks on phone). Three failed on the first run: one was a real, expected change (the admin sidebar gained an item; test updated) and two passed when rerun alone (slow dev server). CI runs the same specs against a production build with retries |
| Production images build and the stack is checked in CI | `stack-smoke` job starts the production Docker Compose stack and runs `scripts/stack_smoke_test.py` (new 2026-10-21; confirm green on GitHub). Found and fixed on the way: the backend image lacked the `scripts` folder its own start-up needs, MinIO's health check used a tool the image may not have, and the backend trusted forwarded headers from any address |
| Audit trail cut-off detection and no duplicate background jobs | Daily anchor check (`app/services/audit_anchor.py`) and a database lock per job (`scheduler.py`), covered by `tests/test_audit_anchor.py` and `tests/test_scheduler_lock.py`, 2026-10-21. On the dev database it reports an old break at audit entry 94 (written 22 September, when hashing changed), not something new |

| Institution decision emails survive a mail outage | Approve, reject, request-info, suspend and reactivate queue their email in the same transaction as the decision; the outbox retries 3 times; SMTP has a 15 s timeout; tests in `tests/test_institution_emails.py`, 2026-10-21 |
| Super-admin MFA recovery | Ten single-use recovery codes at enrolment, accepted at the second step, audited, plus the break-glass script and [BREAK_GLASS.md](BREAK_GLASS.md); covered by `tests/test_mfa.py` and `tests/test_break_glass.py` |

| Payments reach institutions' screens | The four billing details (company name, tax number, MoMo number, bank account) are now forwarded by the production compose file (they were not); until real values are set institutions are told payment instructions are not available yet |

| The whole business journey on a fresh install | 2026-10-27: a fresh clone was set up with `scripts/setup.ps1` on an empty PostgreSQL server, then `scripts/e2e_business_flow.py` ran 18 of 18 steps (apply, approve, issue, verify, stamped PDF, altered copy caught, revoke, audit chain) and `scripts/security_probe.py` passed |
| Every phone screen measured | 2026-10-27: a script walked about 60 screens on a Pixel 5 viewport (public, institution, platform administrator, student portal) and measured sideways overflow, items past the screen edge, small touch targets, console errors and failed requests. No screen scrolls sideways. It found and led to fixes for: the student portal dashboard crashing for every holder (it expected a list but the server sends pages), the platform Overview crashing when a check had no IP address, the portal Health page asking for an address that never existed, and my own new chart stretching the overview on a phone |
| The "no open routes" guard test | It was passing while checking 4 of 184 routes (FastAPI 0.141 keeps included routers behind a wrapper, so listing `app.routes` found almost nothing). It now reads the full list from the API's own OpenAPI description and asserts it sees more than 150. Nothing it newly checks was found open |
| Watchdog, alerts and maintenance mode | `app/services/watchdog.py`, `maintenance.py`; 22 tests in `tests/test_operations.py` cover each problem type, announce-once, reminder timing, recovery, the webhook, escaped text, and that maintenance pauses changes while public verification keeps working. See [MONITORING.md](MONITORING.md) |
| New modules from the requirements | Workflow screen, sessions panel, QR panel, report downloads (PDF, Excel, CSV) and scheduled reports, permission matrix, signing-key page, institution export, charts, verifier access keys: each has tests, and each migration was applied, reversed and re-applied and matches the models. Where to find each, and where the system deliberately differs: [REQUIREMENTS-COVERAGE.md](REQUIREMENTS-COVERAGE.md) |

## Accepted risk
- **python-jose PYSEC-2026-4298** (no fixed release). It needs an asymmetric public key used as an HMAC secret with no algorithm restriction. DDVS verifies every token with one fixed algorithm and the server secret (`app/core/security.py`), so it is not exploitable here. It is ignored by ID in CI with that reason written next to it. Re-check when a fixed release appears or if python-jose is replaced.
- **Pillow CVE-2026-137940** (no fixed release). It crashes a program that divides pixels with `PIL.ImageMath`. DDVS never uses that and opens only JPEG, PNG and WEBP. Ignored by ID in CI.
- **ecdsa PYSEC-2026-1325 / CVE-2024-23342** (its authors plan no fix). A timing weakness when *signing* with ECDSA keys. The package is only installed because python-jose asks for it; DDVS signs documents with Ed25519 and does not load it. The CI audit does not show it, because it reads only the packages named in `requirements.txt`.

## Not yet proven
| Item | What proves it |
|------|----------------|
| CI green on GitHub for this branch | Push the branch and read the run. Nothing was pushed, so CI has not seen these changes |
| Alerts reaching a real person | Set `ALERT_EMAIL` and `ALERT_WEBHOOK_URL` on the server, stop Redis for a minute, and confirm both messages arrive (steps in [MONITORING.md](MONITORING.md)). Also create the external uptime checks |
| The backup reporting to the System screen | Run `infra/backup/backup.sh` with `DDVS_API_URL` and `METRICS_TOKEN` set on the real server and confirm the System screen shows it |
| Scheduled report emails, access keys and the new screens under real use | Tested in code; never used with a real mail provider or real users |
| The production stack, a real domain and HTTPS | Deploy to a Linux host by following [DEPLOYMENT.md](../DEPLOYMENT.md) and note what broke. The stack was not started on this PC (no Docker) |
| Backup and restore on the real server | Repeat the drill with a real bucket, including its deletion lock (Object Lock), and record the time in `docs/BACKUP-RESTORE-DRILL.md` |
| Speed on a real server | Run `scripts/verify_load.py` and `scripts/measure_speed.py` against staging (budget: verify by ID, 95th percentile under 300 ms) |
| Super-admin MFA requirement on a real instance | Built and tested (2026-10-21): `REQUIRE_SUPER_ADMIN_MFA`, on by default in the production stack, never locks anyone out. Still to do: rehearse recovery codes and `--reset-mfa` once on the real server |
| Codes, reset links and welcome emails | Sent directly and never stored, on purpose: they would sit readable in the email queue, and the person can ask again (`tests/test_secret_emails_stay_out_of_database.py`). Everything else is queued and retried. Not yet used with a real mail provider |
| Real email delivery | Staging click-through with a real SMTP account |
| Card payment | Tested with stand-ins and a real signature check, never with a real Stripe key. It is switched off |
| An outside security test and a pilot | See [PILOT-PLAN.md](PILOT-PLAN.md) |

## Known operating limits
- Background jobs run inside the web process, but each takes a database lock, so a second backend copy skips a job that another copy is running. One instance is still the simple, recommended setup.

## Next steps and open decisions (2026-12-27)
Almost everything left needs the owner: a server and domain, an email provider, a backup bucket, legal review, a native Kinyarwanda reader, a pilot and an outside security test. The list, in order, is in [OWNER-ACTIONS.md](OWNER-ACTIONS.md).

Decisions waiting for the project owner:
* How long personal data is kept ([DATA-RETENTION.md](DATA-RETENTION.md)) and one source of truth for billing ([BILLING-SOURCE-OF-TRUTH.md](BILLING-SOURCE-OF-TRUTH.md)).
* A warning at registration when the typed name differs a lot from the linked person's name (three AUCA test documents carry a different printed name from their holder's record).
* A "hashes only" storage mode for institutions that keep their own files (see DEPLOYMENT.md, section 11).
* Moving the lists of known weaknesses (this file, `KNOWN_ISSUES.md`, the audit documents) out of the public repository, if it stays public.

## Outside review, 2026-10-28
An AI-written review scored the project 71/100 and listed gaps. Each point was checked against the code before anything changed. Several were already out of date (it counted 179 tests; there are 1192; it said there were no charts, no confirmation dialogs, no refresh-token reuse detection and no employer API keys, but all exist; it said the secure-storage default is off, but the production default is on; it named two leftover files that are not in the repository).

Accepted and done:
* **Two-step sign-in for institution staff.** The server always allowed it, but only the platform administrator had a screen. Staff now have **Account menu, Two-step sign-in**. While doing it, three real faults were found and fixed: the setup showed no QR code or typeable key (now both, plus a one-tap link for phones), the authenticator showed a long internal ID instead of the email, and a code copied with its space ("123 456") was rejected by the server.
* **A "send me a test email" button** on the System screen, with plain-language reasons when it fails.
* **A permanent query-count test** for the main list screens (30 rows must cost the same queries as 3). No N+1 problem was found.
* **An optional administrator address lock** for nginx, in DEPLOYMENT.md.

Considered and left as they are, on purpose:
* **CAPTCHA on public code requests.** Requests are already limited per address and per target email, and only registered addresses receive mail. A CAPTCHA adds friction and an outside dependency. Revisit if abuse is seen.
* **Holder photo.** A privacy and storage cost. The public page already offers "check the name on your paper copy".
* **Celery or another job runner.** Jobs run under a database lock and emails go through a persistent outbox, so a crash loses nothing. A separate worker adds a container to run and watch. Revisit with more than one server.
* **Async database driver.** Almost every endpoint is a plain `def` run in a thread pool, so the event loop is not blocked. Only four low-traffic endpoints (Google sign-in, the payment webhook and two uploads) are async.
* **A CDN.** The PDFs are private and must not go to a CDN; static website files can use one later.

## Verification strengthened, 2026-10-29
A review of the proposal against the code raised a worry that grades could be changed without detection. Checked: documents issued since snapshot version 2 already sign the grade, evidence type, expiry and course grades, and the verify page shows the signed values. The real gaps were narrower, and four changes close them:
* **The record beside the signature must still say what was signed.** A change made directly in the database to a signed field (holder name, type, department, year, grade, evidence type and details, expiry date, or the stored-file fingerprint) now makes the document TAMPERED, and the institution's integrity check names the fields. Before, an edited expiry date was obeyed, a stored file swapped together with its fingerprint passed, edited evidence details were displayed, and other edits were only listed in a field no screen shows. Eleven new tests proved these holes and now pass. DDVS never edits an issued document (a correction is a reissue), so this cannot misfire on genuine records; a read-only scan of the development database found 0 of 18 such documents affected. Course grades are excluded on purpose: they live on the holder's profile and may change after issue, and verifiers already see the signed copy. Documents issued before snapshots keep their original checks.
* **REPLACED.** A document withdrawn because a corrected version was issued now says "Replaced" and links to the new document. The link is the `reissue_of` value the reissue flow already signs, so it works for past reissues too. A replacement still waiting for approval is not revealed.
* **How each check was made** (typed ID, the scanner in the page, an opened link or printed QR code, a PDF upload, or an access key) is recorded and shown in the institution's verification history and export. Printed QR codes are unchanged.
* **A re-saved PDF gets a plain answer.** A file that names a real document but is not the issued file (edited, or only re-saved or compressed by a messaging app) is still not confirmed, but the page now says why and offers a check by ID.

Known and unchanged: someone holding both the database and an institution's signing key could still forge a document; that is why keys are kept encrypted and a dedicated key store is recommended for production. (Narrowed on 2026-11-07, below.)

## Checks of a paper, and forgeries with a stolen key, 2026-11-07
An outside AI review (scored 82/100) was checked against the code. Several points came from `KNOWN_ISSUES.md` rows that had not been updated after their fixes; each row now states its evidence. Its proposed change (a keyed tag in the QR link) was not adopted: a copied QR code carries a valid tag for the real record, so a fake paper would still pass, and a phone cannot read the printed text. It had also loosened `tests/test_production_config.py` (issue 10 was not a bug); the original was restored. What changed instead:
* **A lookup says what it checked.** A check by number, QR code or link now says "This record is genuine" and that it cannot check the paper in your hand. "This document is genuine" is kept for a PDF upload, which does compare the file.
* **The grade on a paper can be checked.** Next to the printed name, the holder's grade can be typed; the answer is only yes or no, and it is given only when the name matches, so the grade (otherwise behind a code or PIN) cannot be guessed for an unknown holder.
* **Documents signed outside DDVS are reported.** Each signing audit entry now records a fingerprint of the signature, and the daily audit job checks every signed document against them (`app/services/document_register.py`). A document added to the database, or re-signed, with a stolen signing key is reported to the platform administrator unless the attacker also holds `AUDIT_HMAC_KEY`. Documents issued before this change are checked for an issuance entry only.
