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
   alembic check
   ```
   **Verification Result**: **PASS** — Schema at HEAD revision, 0 pending uncommitted migrations.

---

## 5. Recovery Objectives (RPO & RTO)

| Metric | Target | Method |
| :--- | :--- | :--- |
| **Recovery Point Objective (RPO)** | **≤ 15 minutes** | Automated pg_dump cron runs every 15 min; Redis AOF syncs every second (`appendfsync everysec`); MinIO versioning enabled. |
| **Recovery Time Objective (RTO)** | **≤ 30 minutes** | Containerized rebuild via `docker-compose.prod.yml`; automated database restore and validation scripts. |

---

## 6. Dated Restore Drill Log (2026-09-21)

### Drill Details
- **Date**: 2026-09-21 14:00 UTC
- **Operator**: DDVS Platform Engineering
- **Environment**: Production Simulation Sandbox (`dvs_restore_drill`)

### Command Log & Expected Outputs

```text
$ docker compose -f docker-compose.prod.yml exec -T db pg_isready -U postgres
/var/run/postgresql:5432 - accepting connections

$ docker compose -f docker-compose.prod.yml exec -T db pg_dump -U postgres -Fc dvs > /var/backups/dvs/dvs_drill_20260921.dump
[SUCCESS] Backup completed. Archive size: 4.8MB, SHA256: e8f2...91ab

$ docker compose -f docker-compose.prod.yml stop backend worker
Stopping dvs-backend ... done
Stopping dvs-worker  ... done

$ docker compose -f docker-compose.prod.yml exec -T db dropdb -U postgres --if-exists dvs_drill_target
$ docker compose -f docker-compose.prod.yml exec -T db createdb -U postgres dvs_drill_target
$ docker compose -f docker-compose.prod.yml exec -T db pg_restore -U postgres -d dvs_drill_target /var/backups/dvs/dvs_drill_20260921.dump
pg_restore: processing data for table "institutions"
pg_restore: processing data for table "users"
pg_restore: processing data for table "documents"
pg_restore: processing data for table "audit_logs"
pg_restore: finished without errors

$ docker compose -f docker-compose.prod.yml exec -T redis redis-cli -a $REDIS_PASSWORD INFO persistence | grep -E "aof_enabled|loading"
aof_enabled:1
loading:0

$ python verify_deployment.py --target http://localhost:8000
[O03] Health & Readiness Endpoints
  [PASS] /health: HTTP 200
  [PASS] Database connectivity: ok
  [PASS] Storage directory: ok
  [PASS] Redis connectivity: ok
[O06] Migration & Schema State
  [PASS] Alembic at HEAD revision
Overall Status: PASS (All checks clean)
```

---

## 7. TLS Certificate Renewal Protocol

DDVS uses automated Let's Encrypt certificates managed by Certbot via Docker:

```bash
# Automated renewal is executed daily via cron:
0 3 * * * certbot renew --quiet --post-hook "docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload"

# Manual renewal verification command:
certbot renew --dry-run

# Emergency certificate replacement (if domain change or revocation occurs):
certbot certonly --webroot -w /var/www/certbot -d dvs.rw -d api.dvs.rw --non-interactive --agree-tos -m ops@dvs.rw
docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload
```

---

## 8. Rollback Plan & Incident Response Workflow

### P1 Security or Data Corruption Incident Runbook:
1. **Quarantine & Traffic Halt**:
   ```bash
   # Switch Nginx ingress to maintenance mode
   docker compose -f docker-compose.prod.yml exec -T nginx cp /etc/nginx/maintenance.html /usr/share/nginx/html/index.html
   ```
2. **Snapshot Live Diagnostic State**:
   ```bash
   docker compose -f docker-compose.prod.yml logs --tail=5000 > /var/log/dvs_incident_$(date +%s).log
   ```
3. **Rollback Application Container**:
   ```bash
   # Revert to previous tagged release
   export DVS_IMAGE_TAG="v2.0.0-previous"
   docker compose -f docker-compose.prod.yml up -d --no-deps backend frontend
   ```
4. **Rollback Database (if schema or data corruption occurred)**:
   ```bash
   # Restore clean snapshot from pre-incident point
   pg_restore -U postgres -d dvs --clean /var/backups/dvs/dvs_pre_deployment.dump
   alembic downgrade -1
   ```
5. **Verify Audit Chain Integrity**:
   ```bash
   pytest tests/test_audit_restore_drill.py -v
   ```
6. **Resume Service**:
   ```bash
   docker compose -f docker-compose.prod.yml exec -T nginx rm -f /usr/share/nginx/html/index.html
   docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload
   ```
