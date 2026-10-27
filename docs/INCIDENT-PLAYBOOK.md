# Incident playbook: when something goes wrong at 2 a.m.

For whoever's phone just buzzed. Read the first section, then jump to the symptom. You do not need to understand the whole system.

## First ten minutes (always)

1. **Breathe, then write the time down.** Open a note: "02:07 alert received: <what it said>". You will need this for the report.
2. **Look at the System screen.** Admin console, **System & health**. It lists what is broken and what to do first. If you cannot sign in, go to step 4.
3. **Decide how bad it is.**

   | Level | Looks like | Aim |
   |---|---|---|
   | **Critical** | The public cannot verify documents, data may be lost or leaked, the audit check failed | Act now. Tell people within 30 minutes |
   | **High** | Institutions cannot issue, sign-in is broken for many, emails are not leaving | Fix within 4 hours. Tell institutions if it lasts more than an hour |
   | **Normal** | One screen misbehaves, slow, a single institution affected | Next working day. Reply to whoever reported it |

4. **If you cannot reach the site at all:** check the server is on (your hosting provider's panel), then `docker compose ps` on the server.
5. **Make it safe before you make it right.** If you are unsure and people are being affected, turn on **maintenance mode** (System & health). Institutions can still look; nothing can change while you work. Public verification keeps working.
6. **Do not** delete data, "clean up", restart everything at once, or change secrets in a panic. Most incidents are a full disk, an expired key, or one stopped container.

## By symptom

### The website will not load, or says "cannot reach the server"
`docker compose ps` shows which container is down. Restart only that one: `docker compose up -d <name>`. Then `docker compose logs --tail 100 <name>` and read the last error. Nginx down means nobody gets in; the backend down means pages load but nothing works; the database down means the backend answers 503.

### Everyone's sign-in fails
Check **Redis** (System & health). If Redis is down, sign-in limits and codes fail. Restart it. If Redis is fine, check the backend logs for "database". Do **not** raise or remove the login limits to "get people in": they are what stops password guessing.

### Verification gives wrong answers ("not found" for documents that exist)
Do not touch the data. Check the database is the right one (`docker compose exec postgres psql -U <user> -c "select count(*) from documents"`). If the count is far too low, **stop**: switch on maintenance mode and go to *Data loss* below. If the count is right, the verification cache may be stale: `docker compose exec redis redis-cli FLUSHDB`.

### The audit check failed ("ACTION REQUIRED: DDVS audit trail check failed")
Treat as a possible tampering incident. **Change nothing first.** Follow `RUNBOOK.md` section 5: run `python scripts/verify_audit_chain.py` in the backend container, restore the latest backup into a scratch database, compare, and keep the dated anchors in the bucket. Tell the project owner the same day.

### Emails are not arriving (one-time codes, invitations, reports)
System & health shows the mail provider as not set up, or the watchdog reports stuck emails. Check SMTP host, user and password against the provider's panel (a password change or a suspended account is the usual cause). Failed emails are kept and retried; they are not lost.

### Disk full
Delete old backups (`/var/backups/dvs`, keep the newest few), `docker system prune` (images only, **never** `--volumes`), and old logs. Then find what grew.

### Suspected break-in (unexpected admin sign-ins, data you did not expect)
1. Maintenance mode on.
2. Admin console, **Security**: check **Where you are signed in** and sign out every device you do not recognise; change the administrator password.
3. Look at the audit log for the time window (Admin, Audit logs).
4. If a signing key may be exposed, rotate it for that institution (admin, institution, rotate key). Old documents stay verifiable.
5. Write down everything you saw. Do not delete logs. Tell the project owner and, if personal data may have been exposed, follow the legal duty below.

### Data loss or corruption
1. Maintenance mode on. Stop the backend (`docker compose stop backend`) so nothing new overwrites evidence.
2. Do **not** run anything that writes to the database.
3. Check the backups: System & health shows the last good one.
4. First practise the restore on a scratch machine with `./infra/backup/restore_drill.sh`; then restore for real by following `docs/BACKUP-RESTORE-DRILL.md`, "How to restore after a real disaster".
5. After restoring, run the audit chain check, then switch the backend back on and maintenance mode off.

## Who does what

Fill this in **before** you launch, and keep a printed copy.

| Role | Name | Phone | Backup person |
|---|---|---|---|
| First responder (receives alerts) | | | |
| Technical owner (can change the server) | | | |
| Project owner (decides, talks to partners) | | | |
| Hosting provider support | | | account / ticket address: |
| Mail provider support | | | |

## Telling people

Be early, plain and short. Say what is affected, what is not, and when you will say more. Never speculate about causes. Use **System & health, maintenance mode** for a notice on every page, or **Announcements** in the admin console for an institution-wide notice.

> **Short notice (during):** "We are investigating a problem with <what>. Checking documents still works. We will update by <time>."
>
> **Resolved:** "The problem with <what> is fixed as of <time>. <Anything people must do, or 'nothing is needed'>. We are sorry for the trouble."

If an incident may have exposed personal data, there is a legal duty to report it. Rwanda's data protection law and its regulator set the time limit and the form; confirm the current rules with a lawyer **now**, not during an incident, and write the answer into this page.

## Within a week: the review (no blame)

Write one page: what happened, the timeline from your note, how it was noticed, how long until it was fixed, why it happened, and **one change** that makes it less likely or faster to notice next time (often a new watchdog check). Keep it in `docs/incidents/` so the next person can learn from it.

## Related

`docs/MONITORING.md` (what alerts exist) · `RUNBOOK.md` (deploy, rollback, key rotation) · `docs/BACKUP-RESTORE-DRILL.md` (restoring) · `DEPLOYMENT.md` (setting the server up)
