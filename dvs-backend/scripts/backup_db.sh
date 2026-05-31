#!/usr/bin/env bash
set -u

timestamp() {
  date +"%Y-%m-%dT%H:%M:%S%z"
}

if [ -z "${DATABASE_URL:-}" ]; then
  echo "$(timestamp) ERROR DATABASE_URL is not set"
  exit 1
fi

backup_dir="./backups"
mkdir -p "$backup_dir"

backup_file="$backup_dir/dvs_backup_$(date +"%Y%m%d_%H%M%S").sql"

if pg_dump "$DATABASE_URL" > "$backup_file"; then
  echo "$(timestamp) INFO database backup saved to $backup_file"
else
  status=$?
  rm -f "$backup_file"
  echo "$(timestamp) ERROR database backup failed with status $status"
  exit "$status"
fi

find "$backup_dir" -maxdepth 1 -type f -name "dvs_backup_*.sql" -printf "%T@ %p\n" \
  | sort -rn \
  | awk 'NR > 7 {print $2}' \
  | xargs -r rm -f
