# DDVS Operational & Incident Response Runbook

> **Project:** Digital Document Verification System (DDVS)  
> **Partner:** Rwanda TVET Board (RTB) — Digitalization Division  
> **Requirement IDs:** `O08`, `O04`, `O06`  
> **Last Updated:** 2026-09-19  

---

## 1. Pre-Deployment Checklist

1. **Environment Audit**: Ensure all required environment variables are configured (see `.env.example`). Production deployments will fail startup if default secrets are detected (`S03` enforcement).
2. **Infrastructure Verification**:
   - PostgreSQL DB running on port `5432` with connection pool bounds.
   - MinIO Object Storage running on port `9000` with bucket `dvs-storage`.
   - Redis Cache running on port `6379` with `AOF` persistence enabled.
3. **Database Migration Verification**:
   ```bash
   cd dvs-backend
   alembic upgrade head
   alembic current
   ```

---

## 2. Standard Deployment Steps

1. **Build Container Images**:
   ```bash
   docker-compose -f docker-compose.prod.yml build
   ```
2. **Run Deployment Validation Script**:
   ```bash
   python verify_deployment.py
   ```
3. **Verify System Health**:
   Query endpoint `GET /health/detailed` to confirm `status: ok` across database, storage, and Redis services.

---

## 3. Incident Severity Matrix & Escalation Protocol (`O08`)

| Severity | Definition | Impact | Initial Response Window | Escalation Target |
|---|---|---|---|---|
| **P0 — Critical** | Database down, cryptographic signing broken, public verification failing | System un-operational | **< 15 minutes** | Technical Lead & RTB Operations Director |
| **P1 — High** | MinIO storage read degradation, OTP email delivery delay | Core flows impacted | **< 1 hour** | Lead Infrastructure Engineer |
| **P2 — Medium** | Non-critical reporting export slow, dashboard chart load error | Operational slowdown | **< 4 hours** | Frontend / API Developer |
| **P3 — Low** | UI copy typo, non-blocking minor style issue | Cosmetic | **< 24 hours** | Core Development Team |

### Escalation Contacts
* **DDVS Technical Lead / Mr. Jospin Nabonyimana**: `jospin@auca.ac.rw` | +250 780 000 000
* **RTB Digitalization Division Lead**: `digitalization@rtb.gov.rw`
* **DDVS Infrastructure & Security On-Call**: `security@dvs.rw`

---

## 4. Emergency Playbooks

### Playbook A: Compromised Institution Signing Key Rotation (`T08`)
1. Log in as Super Admin.
2. Trigger key rotation API endpoint:
   ```bash
   POST /api/v1/admin/institutions/{id}/rotate-key
   ```
3. The system automatically moves the compromised key to `retired_public_keys` and issues a new Ed25519 key pair.
4. Historical verification continues seamlessly while future document issuance uses the new active key.

### Playbook B: Zero-Downtime Rollback Procedure (`O08`)
1. Revert container image tags to previous stable SHA:
   ```bash
   docker-compose -f docker-compose.prod.yml up -d --no-deps --build backend frontend
   ```
2. If database schema was upgraded, downgrade Alembic migration safely:
   ```bash
   cd dvs-backend
   alembic downgrade -1
   ```
3. Purge verification cache to clear stale data:
   ```bash
   redis-cli FLUSHDB
   ```
4. Verify deployment health:
   ```bash
   python verify_deployment.py
   ```

### Playbook C: Database Data Restoration from Backup (`O04`)
1. Stop backend services to prevent concurrent writes:
   ```bash
   docker-compose -f docker-compose.prod.yml stop backend
   ```
2. Restore from the latest backup. Follow "How to restore after a real disaster" in
   `docs/BACKUP-RESTORE-DRILL.md` (decrypt the backup, then `pg_restore`). Use
   `./infra/backup/restore_drill.sh` first if you want to check a backup without touching the live data.
3. Restart backend services and verify audit chain integrity:
   ```bash
   cd dvs-backend && pytest tests/test_audit_restore_drill.py -v
   ```
