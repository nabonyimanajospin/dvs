#!/usr/bin/env bash
# ==============================================================================
# DDVS backup: database + stored files + audit-log anchor -> encrypted -> off the server.
#
# Run it every night from cron (see docs/BACKUP-RESTORE-DRILL.md). It exits with an error
# (and never writes the "last success" mark) if ANY step fails, so a broken backup cannot
# look like a good one.
#
# Needed on the server: docker compose, `age` (encryption) and the `aws` command-line tool, which works
# with any S3-compatible bucket. (The MinIO client `mc` is no longer used: its makers withdrew the download.)
#
# Settings come from the environment or from ./.env in the project folder:
#   POSTGRES_USER            database owner used by docker-compose.prod.yml   (required)
#   POSTGRES_DB              database name                                    (default dvs)
#   BACKUP_AGE_RECIPIENT     public key of the person who may decrypt         (required)
#   BACKUP_S3_ENDPOINT       https address of the S3-compatible service       (required)
#   BACKUP_S3_BUCKET         bucket name (use a bucket with Object Lock)      (required)
#   BACKUP_S3_ACCESS_KEY / BACKUP_S3_SECRET_KEY  key that may add to that bucket (or AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)
#   MINIO_ENDPOINT / MINIO_ACCESS_KEY / MINIO_SECRET_KEY / MINIO_BUCKET / MINIO_SECURE
#                            where the stored PDFs live: the same settings the application uses
#   DDVS_API_URL + METRICS_TOKEN  where to report "backup done" (e.g. http://127.0.0.1:8000); optional but
#                                 recommended, because the watchdog alerts you when a night is missed
#
# Escape hatches, for tests and first setup only (each prints a loud warning):
#   BACKUP_ALLOW_UNENCRYPTED=1   skip encryption
#   BACKUP_LOCAL_ONLY=1          do not copy off the server
#   BACKUP_SKIP_FILES=1          do not back up the stored PDFs
# ==============================================================================
set -euo pipefail

cd "$(dirname "$0")/../.."
if [ -f .env ]; then set -a; . ./.env; set +a; fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BASE="${BACKUP_WORK_DIR:-/var/backups/dvs}"
WORK="${BASE}/${STAMP}"
PG="${PG_CMD_PREFIX:-docker compose -f docker-compose.prod.yml exec -T postgres}"
DB_USER="${POSTGRES_USER:?POSTGRES_USER must be set}"
DB_NAME="${POSTGRES_DB:-dvs}"
KEEP_LOCAL_DAYS="${BACKUP_KEEP_LOCAL_DAYS:-7}"

# S3-compatible services do not all know the newest upload checksums; without this some refuse the files.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"

fail() { echo "BACKUP FAILED: $*" >&2; exit 1; }
warn() { echo "WARNING: $*" >&2; }
log()  { echo "[$(date -u +%H:%M:%S)] $*"; }

mkdir -p "$WORK"
chmod 700 "$WORK"
trap 'rm -rf "${WORK}/files" "${WORK}/db.list"' EXIT
log "Backup ${STAMP} started"

# 1. The database, in PostgreSQL's own format, checked by reading it back.
log "[1/5] Database"
$PG pg_dump -U "$DB_USER" -d "$DB_NAME" --format=custom --no-owner > "${WORK}/db.dump" \
  || fail "pg_dump could not read the database"
[ -s "${WORK}/db.dump" ] || fail "the database dump is empty"
$PG pg_restore --list < "${WORK}/db.dump" > "${WORK}/db.list" \
  || fail "the database dump cannot be read back"
grep -q "TABLE DATA public audit_logs" "${WORK}/db.list" \
  || fail "the dump does not contain the audit log table: it is not a complete backup"
log "      dump is $(du -h "${WORK}/db.dump" | cut -f1) and readable"

# 2. The audit-log anchor: the newest entry's id and hash. Stored away from the database, it
#    reveals if the end of the log is ever cut off, which the log itself cannot show.
log "[2/5] Audit-log anchor"
$PG psql -U "$DB_USER" -d "$DB_NAME" -At -F '|' \
  -c "select id, chain_hash, to_char(created_at, 'YYYY-MM-DD\"T\"HH24:MI:SS') from audit_logs order by id desc limit 1" \
  > "${WORK}/audit-head.txt" || fail "could not read the newest audit-log entry"
[ -s "${WORK}/audit-head.txt" ] || echo "none" > "${WORK}/audit-head.txt"
log "      anchor: $(cut -c1-60 "${WORK}/audit-head.txt")"

# 3. The stored files (the stamped certificates).
log "[3/5] Stored files"
if [ "${BACKUP_SKIP_FILES:-0}" = "1" ]; then
  warn "BACKUP_SKIP_FILES=1: the stored certificate PDFs are NOT in this backup"
else
  command -v aws >/dev/null 2>&1 || fail "the aws command-line tool is not installed; install it or set BACKUP_SKIP_FILES=1"
  : "${MINIO_ENDPOINT:?MINIO_ENDPOINT must be set}" "${MINIO_ACCESS_KEY:?MINIO_ACCESS_KEY must be set}" "${MINIO_SECRET_KEY:?MINIO_SECRET_KEY must be set}"
  [ "${MINIO_SECURE:-true}" = "false" ] && SCHEME=http || SCHEME=https
  mkdir -p "${WORK}/files"
  AWS_ACCESS_KEY_ID="$MINIO_ACCESS_KEY" AWS_SECRET_ACCESS_KEY="$MINIO_SECRET_KEY" \
    aws s3 sync --only-show-errors --endpoint-url "${SCHEME}://${MINIO_ENDPOINT}" "s3://${MINIO_BUCKET:-dvs-storage}" "${WORK}/files" \
    || fail "could not copy the stored files"
  FILES="$(find "${WORK}/files" -type f | wc -l | tr -d ' ')"
  DOCS="$($PG psql -U "$DB_USER" -d "$DB_NAME" -At -c "select count(*) from documents where coalesce(stamped_pdf_key, '') <> ''" | tr -d '\r')"
  [ "$FILES" -ge "$DOCS" ] || fail "the storage has ${FILES} files but the database expects at least ${DOCS} document PDFs"
  log "      ${FILES} files for ${DOCS} documents with a PDF"
  tar -cf "${WORK}/files.tar" -C "${WORK}" files || fail "could not pack the stored files"
fi

# 4. One package, encrypted so a stolen copy is unreadable.
log "[4/5] Package and encrypt"
PACKAGE="${WORK}/ddvs-${STAMP}.tar"
tar -cf "$PACKAGE" -C "$WORK" db.dump audit-head.txt $( [ -f "${WORK}/files.tar" ] && echo files.tar )
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  command -v age >/dev/null 2>&1 || fail "age (encryption) is not installed"
  age -r "$BACKUP_AGE_RECIPIENT" -o "${PACKAGE}.age" "$PACKAGE" || fail "encryption failed"
  rm -f "$PACKAGE"
  PACKAGE="${PACKAGE}.age"
elif [ "${BACKUP_ALLOW_UNENCRYPTED:-0}" = "1" ]; then
  warn "BACKUP_ALLOW_UNENCRYPTED=1: this backup is NOT encrypted. Use only for tests."
else
  fail "BACKUP_AGE_RECIPIENT is not set: refusing to make an unencrypted backup"
fi
rm -f "${WORK}/db.dump" "${WORK}/files.tar"

# 5. Off the server. A backup on the same machine disappears with the machine.
log "[5/5] Copy off the server"
if [ "${BACKUP_LOCAL_ONLY:-0}" = "1" ]; then
  warn "BACKUP_LOCAL_ONLY=1: this backup is NOT off the server and will be lost with it"
else
  command -v aws >/dev/null 2>&1 || fail "the aws command-line tool is not installed"
  : "${BACKUP_S3_ENDPOINT:?BACKUP_S3_ENDPOINT must be set}" "${BACKUP_S3_BUCKET:?BACKUP_S3_BUCKET must be set}"
  export AWS_ACCESS_KEY_ID="${BACKUP_S3_ACCESS_KEY:-${AWS_ACCESS_KEY_ID:-}}" AWS_SECRET_ACCESS_KEY="${BACKUP_S3_SECRET_KEY:-${AWS_SECRET_ACCESS_KEY:-}}"
  aws s3 cp --only-show-errors --endpoint-url "$BACKUP_S3_ENDPOINT" "$PACKAGE" "s3://${BACKUP_S3_BUCKET}/daily/$(basename "$PACKAGE")" \
    || fail "could not upload the backup"
  # The anchor is only a hash: stored separately and in the clear so it can be read without the key.
  aws s3 cp --only-show-errors --endpoint-url "$BACKUP_S3_ENDPOINT" "${WORK}/audit-head.txt" "s3://${BACKUP_S3_BUCKET}/anchors/audit-head-${STAMP}.txt" \
    || fail "could not upload the audit-log anchor"
  log "      uploaded to ${BACKUP_S3_BUCKET}"
fi

# Only now is it a good backup.
echo "$STAMP" > "${BASE}/last_success"

# Tell the application, so the admin System screen shows it and the watchdog can alert when a night is missed.
# Best effort: a failure here must not turn a good backup into a failed one (the watchdog notices silence).
if [ -n "${DDVS_API_URL:-}" ] && [ -n "${METRICS_TOKEN:-}" ]; then
  SIZE="$(stat -c %s "$PACKAGE" 2>/dev/null || echo 0)"
  curl -fsS -m 20 -X POST "${DDVS_API_URL%/}/api/v1/ops/backup-heartbeat" \
    -H "Authorization: Bearer ${METRICS_TOKEN}" -H "Content-Type: application/json" \
    -d "{\"stamp\":\"${STAMP}\",\"size_bytes\":${SIZE}}" >/dev/null \
    && log "Reported to the application" \
    || warn "could not report the backup to the application (it will alert if reports stop)"
else
  warn "DDVS_API_URL / METRICS_TOKEN not set: the application will not know this backup happened"
fi
find "$BASE" -mindepth 1 -maxdepth 1 -type d -mtime "+${KEEP_LOCAL_DAYS}" -exec rm -rf {} + 2>/dev/null || true
log "Backup ${STAMP} finished: $(basename "$PACKAGE")"
