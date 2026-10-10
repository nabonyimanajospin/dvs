#!/usr/bin/env bash
# ==============================================================================
# DDVS restore drill: prove that a backup can really be restored.
#
# Restores a backup into a throw-away database (never the live one) and checks it:
#   * the database restores without errors,
#   * the audit log still ends where the stored anchor says it should (so nothing was cut off),
#   * the main tables have data.
# Prints PASS or FAIL and exits 0 or 1. Run it monthly (see docs/BACKUP-RESTORE-DRILL.md).
#
# Usage:  restore_drill.sh <db.dump> [audit-head.txt]
#   Unpack the downloaded backup first:  age -d -i key.txt ddvs-....tar.age | tar -x
#
# Environment: POSTGRES_USER (required); POSTGRES_DB (dvs); PG_CMD_PREFIX for tests.
# ==============================================================================
set -euo pipefail

DUMP="${1:?Usage: restore_drill.sh <db.dump> [audit-head.txt]}"
ANCHOR="${2:-}"
cd "$(dirname "$0")/../.."
if [ -f .env ]; then set -a; . ./.env; set +a; fi

PG="${PG_CMD_PREFIX:-docker compose -f docker-compose.prod.yml exec -T postgres}"
DB_USER="${POSTGRES_USER:?POSTGRES_USER must be set}"
DRILL_DB="dvs_restore_drill_$(date +%s)"
LIVE_DB="${POSTGRES_DB:-dvs}"
failures=0

check() { # check "what" command...
  local what="$1"; shift
  if "$@"; then echo "  PASS  ${what}"; else echo "  FAIL  ${what}"; failures=$((failures + 1)); fi
}
sql() { $PG psql -U "$DB_USER" -d "$DRILL_DB" -At -c "$1"; }

[ "$DRILL_DB" != "$LIVE_DB" ] || { echo "refusing to touch the live database"; exit 1; }
[ -s "$DUMP" ] || { echo "FAIL: $DUMP is missing or empty"; exit 1; }

cleanup() { $PG dropdb -U "$DB_USER" --if-exists "$DRILL_DB" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "Restoring into the scratch database ${DRILL_DB} (the live database is not touched)"
$PG createdb -U "$DB_USER" "$DRILL_DB"
check "the dump restores without errors" bash -c "$PG pg_restore -U '$DB_USER' -d '$DRILL_DB' --no-owner --exit-on-error < '$DUMP'"

rows() { sql "select count(*) from $1" 2>/dev/null || true; }   # empty when the table is missing
for table in institutions users documents audit_logs; do
  count="$(rows "$table")"
  check "table ${table} is present (${count} rows)" test -n "$count"
done

if [ -n "$ANCHOR" ] && [ -s "$ANCHOR" ]; then
  line="$(head -n1 "$ANCHOR")"
  if [ "$line" = "none" ]; then
    check "the anchor says the log was empty, and it is" test "$(rows audit_logs)" = "0"
  else
    anchor_id="${line%%|*}"; rest="${line#*|}"; anchor_hash="${rest%%|*}"
    in_db="$(sql "select chain_hash from audit_logs where id = ${anchor_id}" 2>/dev/null || true)"
    check "the audit-log entry ${anchor_id} from the anchor is in the restored database" test -n "$in_db"
    check "...and its hash matches the anchor" test "$in_db" = "$anchor_hash"
  fi
else
  echo "  note  no anchor file given: cannot check that the end of the audit log is intact"
fi

if [ "$failures" -eq 0 ]; then echo "RESTORE DRILL: PASS"; else echo "RESTORE DRILL: FAIL (${failures} problem(s))"; exit 1; fi
