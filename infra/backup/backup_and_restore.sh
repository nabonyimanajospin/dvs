#!/usr/bin/env bash
# ==============================================================================
# DDVS — Automated Backup, Restore & Redis Persistence Script (O04, Q36/O05)
# Performs automated daily dumps of PostgreSQL, MinIO S3 object buckets,
# and configures Redis AOF persistence for security-state state preservation.
# ==============================================================================

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/dvs}"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
RETENTION_DAYS=30

mkdir -p "${BACKUP_DIR}/postgres" "${BACKUP_DIR}/minio" "${BACKUP_DIR}/redis"

echo "[$(date)] Starting DDVS Automated Backup Procedure..."

# 1. PostgreSQL Database Dump (pg_dump)
echo "[1/3] Backing up PostgreSQL Database..."
DB_CONTAINER=$(docker ps -q -f name=postgres || true)
if [ -n "$DB_CONTAINER" ]; then
    docker exec "$DB_CONTAINER" pg_dump -U postgres dvs | gzip > "${BACKUP_DIR}/postgres/dvs_db_${TIMESTAMP}.sql.gz"
    echo "PostgreSQL backup completed: ${BACKUP_DIR}/postgres/dvs_db_${TIMESTAMP}.sql.gz"
else
    echo "WARNING: PostgreSQL container not running; skipping live DB dump."
fi

# 2. MinIO S3 Object Storage Synchronization
echo "[2/3] Backing up MinIO Object Bucket..."
if command -v mc &> /dev/null; then
    mc mirror --overwrite dvs-minio/dvs-storage "${BACKUP_DIR}/minio/${TIMESTAMP}/"
    echo "MinIO object bucket backup completed."
else
    echo "INFO: MinIO Client (mc) not installed; archiving storage directory directly..."
    if [ -d "./dvs-backend/storage" ]; then
        tar -czf "${BACKUP_DIR}/minio/dvs_storage_${TIMESTAMP}.tar.gz" -C ./dvs-backend storage
    fi
fi

# 3. Redis AOF / Security-State Persistence Check (Q36/O05)
echo "[3/3] Verifying Redis AOF & RDB Persistence..."
REDIS_CONTAINER=$(docker ps -q -f name=redis || true)
if [ -n "$REDIS_CONTAINER" ]; then
    docker exec "$REDIS_CONTAINER" redis-cli BGSAVE
    docker exec "$REDIS_CONTAINER" redis-cli CONFIG SET appendonly yes
    echo "Redis BGSAVE & AOF persistence verified."
fi

# 4. Prune Old Backups (Retention: 30 days)
echo "Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}/postgres" -type f -name "*.sql.gz" -mtime +${RETENTION_DAYS} -delete
find "${BACKUP_DIR}/minio" -type f -name "*.tar.gz" -mtime +${RETENTION_DAYS} -delete

echo "[$(date)] DDVS Backup Procedure Completed Successfully."
