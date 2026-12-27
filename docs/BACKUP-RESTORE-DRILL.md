# DDVS backups and the restore drill

**In one sentence:** every night the system copies its database, its stored certificate files and a small
"audit-log fingerprint" to a bucket **outside the server**, encrypted, and once a month you prove the copy
really restores.

## What is backed up, and why each part matters

| Part | Why it matters |
|---|---|
| The database | Every institution, student, document record, signature and the audit log. |
| The stored files | The stamped certificate PDFs. The database holds only their fingerprint, so lose the files and the documents cannot be downloaded again. |
| The audit-log fingerprint (the newest entry's id and hash) | The audit log can show that an entry was changed, but not that the **end** of it was cut off. A copy of the fingerprint kept away from the database shows that. |

## Keep these secrets safe, separately from the backups

A restored database is useless without them. Store them in a password manager **and** on paper in a safe place.
Never put them in the backup bucket.

- `SIGNING_KEY_PASSWORD` and `KMS_MASTER_KEY`: unlock every institution's signing key. Without them, the system cannot issue new documents.
- `AUDIT_HMAC_KEY`: needed to check the audit log.
- `DVS_APP_DB_PASSWORD`, `SECRET_KEY`.
- The **backup decryption key** (the private half of the `age` key). Lose it and the backups cannot be opened.

## One-time setup

1. **Bucket.** Create a bucket at any S3-compatible service. Turn on **Object Lock** (compliance mode) and **versioning**, with a
   retention of 35 days for the `daily/` folder and 12 months for `anchors/`. Object Lock means that nobody, including an attacker
   who takes over the server, can delete or overwrite a backup before it expires.
2. **Write-only key.** Create an access key for the server that may only *add* objects (no delete, no overwrite). Keep the
   key that can read and delete somewhere else.
3. **Encryption key.** On your own computer: `age-keygen -o backup-key.txt`. Put the line starting `age1…` in the server's settings as
   `BACKUP_AGE_RECIPIENT`. Keep `backup-key.txt` offline (see the secrets above).
4. **Server tools.** Install `age` and the `aws` command-line tool. (Older versions of this page also asked for the MinIO client `mc`. Its makers
   withdrew the download, checked 2026-12-27, so the script now uses `aws` for everything.)
5. **Settings** (in the server's `.env`): `BACKUP_AGE_RECIPIENT`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY` and
   `BACKUP_S3_SECRET_KEY`. The document storage is read with the application's own `MINIO_...` settings.
6. **Schedule it:** `0 2 * * * cd /opt/dvs && ./infra/backup/backup.sh >> /var/log/dvs-backup.log 2>&1`

The script stops with an error, and does **not** record a success, if any step fails: the dump cannot be read back, the
files cannot be copied, there are fewer files than documents, encryption is missing, or the upload fails. Point your uptime monitor at the file
`/var/backups/dvs/last_success`: if it is more than 26 hours old, something is wrong.

## The monthly restore drill

A backup nobody has restored is only a hope. Once a month:

1. Download the latest `daily/ddvs-….tar.age` and the matching `anchors/audit-head-….txt` from the bucket.
2. Decrypt and unpack: `age -d -i backup-key.txt ddvs-….tar.age | tar -x`
3. Run: `./infra/backup/restore_drill.sh db.dump audit-head.txt`

It restores into a **throw-away database** (the live one is never touched), then checks that the main tables have data and
that the audit log still ends exactly where the stored fingerprint says. It prints `RESTORE DRILL: PASS` or `FAIL`.
Write the date and result in the log at the bottom of this page.

**If the drill fails on the audit-log check**, treat it as a possible tampering incident: the end of the log was removed or an
entry was changed after the backup. Keep the backups, do not delete anything, and investigate before restoring.

## How to restore after a real disaster

1. New server: install Docker, copy the project, restore the secrets listed above into `.env`.
2. Start only the database: `docker compose -f docker-compose.prod.yml up -d postgres`
3. Decrypt a backup, then: `docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U "$POSTGRES_USER" -d dvs --no-owner --no-privileges --exit-on-error < db.dump`
   It must print nothing. (`--no-privileges` because the limited database user does not exist yet; the application creates it, with the right permissions, when it starts.)
4. Put the files back. The package holds them in `files.tar`: `tar -xf files.tar`, then, with the keys of the document storage,
   `aws s3 sync --endpoint-url https://<storage host> ./files s3://dvs-storage`
5. Start everything: `docker compose -f docker-compose.prod.yml up -d`, then open a few documents on the verify page and
   run `docker compose -f docker-compose.prod.yml exec backend python scripts/verify_audit_chain.py`.

Targets: lose at most **one day** of data (RPO 24 h) and be back within **four hours** (RTO 4 h). To lose less than a day,
add continuous database archiving later.

## What has actually been tested

Tested on 2026-10-10 with a real PostgreSQL 18 and the real scripts, against a copy of the development data (16 institutions,
14 documents, 146 audit entries):

| Test | Result |
|---|---|
| Backup with no encryption key set | Refused, no success recorded |
| Backup in test mode | Dump made and read back, fingerprint captured, loud warnings, success recorded only at the end |
| Restore drill on a good backup | PASS |
| Restore drill when the audit log was cut off after the backup | FAIL (as it should) |
| Restore drill when an audit entry was rewritten | FAIL (as it should) |
| Restore drill on a damaged dump | FAIL, no scratch database left behind |

Tested on 2026-12-27 on the development PC (Windows 11, Intel i7-8565U, 8 GB of memory, PostgreSQL 16) with the real scripts, real `age` encryption, the real `aws`
tool and a local S3 test service. The data was a test copy: 321 documents, 645 stored files, 526 audit entries.

| Test | Result |
|---|---|
| Backup when the storage has fewer files than the database expects | Refused, no success recorded |
| Full backup: database, files, encryption, upload | Finished in 52 seconds, 4.6 MB |
| Opening the package without the key | Refused by `age` |
| Restore from the bucket alone into a **new, empty** PostgreSQL server | No errors with the command above. Without `--no-privileges` it printed 40 permission errors, although the data was complete |
| The application on the restored copy | Started; staff signed in with their old password |
| 20 restored documents, picked at random | 20 of 20 verify, 20 of 20 PDFs open, 3 of 3 uploaded PDFs are recognised |
| Audit log | All entries verify; the application's own user still cannot change or delete them |
| `restore_drill.sh` with the off-site fingerprint | PASS |

**Not yet tested:** a real bucket with Object Lock, the nightly schedule, and the Docker commands. The first run on the real server must be watched,
followed by a restore drill from the bucket.

## Drill log

| Date | Who | Result | Notes |
|---|---|---|---|
| 2026-10-10 | Development test (local PostgreSQL, no Docker, no bucket) | PASS | Database and audit-fingerprint parts only. Repeat on the real server. |
| 2026-12-27 | Development test (new PostgreSQL server, local S3 test service, no Docker) | PASS | Everything in the package, from the bucket to a verified document. Repeat on the real server. |
