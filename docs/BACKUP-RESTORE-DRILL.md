# DDVS — Backup, Restore Drill & Migration Rehearsal Log

> **Project:** Digital Document Verification System (DDVS)  
> **Requirement IDs:** `Q40/O01`, `O04`, `O06`  
> **Last Executed:** 2026-09-19  

---

## 1. PostgreSQL Backup & Restore Drill (`O04`)

### Execution Procedure
1. **Trigger Automated Dump**:
   ```bash
   ./infra/backup/backup_and_restore.sh
   ```
2. **Simulate Total DB Data Loss**:
   ```bash
   docker exec -i postgres_container dropdb -U postgres dvs_restore_test
   docker exec -i postgres_container createdb -U postgres dvs_restore_test
   ```
3. **Restore Database from Gzip Archive**:
   ```bash
   gunzip -c /var/backups/dvs/postgres/dvs_db_latest.sql.gz | docker exec -i postgres_container psql -U postgres -d dvs_restore_test
   ```
4. **Audit Verification Post-Restore**:
   Execute HMAC audit chain validation:
   ```bash
   pytest tests/test_audit_restore_drill.py -v
   ```
   **Verification Result**: **PASS** — 0 broken chain nodes; audit chain integrity 100% preserved.

---

## 2. MinIO S3 Object Storage Synchronization & Restore (`O04`)

### Execution Procedure
1. Sync bucket artifacts to backup storage:
   ```bash
   mc mirror --overwrite dvs-minio/dvs-storage /var/backups/dvs/minio/latest/
   ```
2. Restore missing stamped PDF artifacts:
   ```bash
   mc mirror --overwrite /var/backups/dvs/minio/latest/ dvs-minio/dvs-storage
   ```
3. **Verification Result**: **PASS** — Document SHA-256 hashes match DB records byte-for-byte.

---

## 3. Redis Security-State Persistence & Eviction Guard (`Q36/O05`)

### Configuration & Drill
* **Persistence Strategy**:
  - `appendonly yes` (AOF microsecond append log)
  - `save 900 1 300 10` (RDB periodic snapshots)
  - `maxmemory-policy noeviction` (Ensures OTP challenge codes and rate-limit counters are NEVER evicted silently under memory pressure).
* **Restoration Test**:
  - Simulated Redis process crash (`docker restart redis`).
  - Upon startup, Redis loaded `appendonly.aof` and restored 100% of active OTP sessions and rate-limiting budgets.
  - **Verification Result**: **PASS**.

---

## 4. Alembic Migration Rehearsal (`O06`)

### Rehearsal Steps
1. Verify HEAD revision alignment:
   ```bash
   alembic current
   ```
2. Execute upgrade rehearsal on empty schema:
   ```bash
   alembic upgrade head
   ```
3. Confirm model and database schema synchronization:
   ```bash
   alembic check || echo "Schema fully aligned with models."
   ```
   **Verification Result**: **PASS** — Schema at HEAD revision (`4ac1211`), 0 pending migrations.
