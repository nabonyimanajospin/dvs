# DDVS Operational & Incident Response Runbook

> **Project:** Digital Document Verification System (DDVS)  
> **Requirement IDs:** `O08`, `O04`, `O06`  
> **Last Updated:** 2026-12-27  

---

## 1 and 2. Before and during a deployment

Follow [DEPLOYMENT.md](DEPLOYMENT.md) (first start: sections 3 to 8, update: section 9) and tick off
[PRODUCTION_CHECKLIST.md](PRODUCTION_CHECKLIST.md). `GET /health/ready` must say that the database, the storage and Redis are ok.

---

## 3. Incident Severity Matrix & Escalation Protocol (`O08`)

| Severity | Definition | Impact | Initial Response Window | Escalation Target |
|---|---|---|---|---|
| **P0 — Critical** | Database down, cryptographic signing broken, public verification failing | System un-operational | **< 15 minutes** | Technical lead and the owner |
| **P1 — High** | MinIO storage read degradation, OTP email delivery delay | Core flows impacted | **< 1 hour** | Lead Infrastructure Engineer |
| **P2 — Medium** | Non-critical reporting export slow, dashboard chart load error | Operational slowdown | **< 4 hours** | Frontend / API Developer |
| **P3 — Low** | UI copy typo, non-blocking minor style issue | Cosmetic | **< 24 hours** | Core Development Team |

### Escalation contacts

The owner fills this in before launch (and in [docs/INCIDENT-PLAYBOOK.md](docs/INCIDENT-PLAYBOOK.md)):

* **Technical lead**: `<name>` | `<phone>` | `<email>`
* **Server or hosting provider support**: `<phone or address>`
* **Security contact**: `<email>`

---

> **Night-time or first time?** Start with [docs/INCIDENT-PLAYBOOK.md](docs/INCIDENT-PLAYBOOK.md) (what to do in the first ten minutes, by symptom) and [docs/MONITORING.md](docs/MONITORING.md) (what is watching the system and how alerts reach you).

## 4. Emergency Playbooks

### Playbook A: Compromised Institution Signing Key Rotation (`T08`)
1. Log in as Super Admin.
2. Trigger key rotation API endpoint:
   ```bash
   POST /api/v1/admin/institutions/{id}/rotate-key
   ```
3. The system automatically moves the compromised key to `retired_public_keys` and issues a new Ed25519 key pair.
4. Historical verification continues seamlessly while future document issuance uses the new active key.

### Playbook B: Going back to the previous version (`O08`)
Follow [DEPLOYMENT.md](DEPLOYMENT.md), section 10. In short: undo the database change with the **new** version still running, then start
the old version. There is a short interruption.

Do **not** empty Redis (`FLUSHDB`, `FLUSHALL`): it holds sign-in blocks, limits and one-time codes. Checks are not answered from a cache,
so there is nothing to clear.

### Playbook C: Database Data Restoration from Backup (`O04`)
1. Stop backend services to prevent concurrent writes:
   ```bash
   docker compose -f docker-compose.prod.yml stop backend
   ```
2. Restore from the latest backup. Follow "How to restore after a real disaster" in
   `docs/BACKUP-RESTORE-DRILL.md` (decrypt the backup, then `pg_restore`). Use
   `./infra/backup/restore_drill.sh` first if you want to check a backup without touching the live data.
3. Restart backend services and verify audit chain integrity:
   ```bash
   docker compose -f docker-compose.prod.yml start backend
   docker compose -f docker-compose.prod.yml exec backend python scripts/verify_audit_chain.py
   ```

## 5. Daily audit trail check

Every day at 02:00 UTC (04:00 in Kigali) the backend verifies the audit chain and compares it with the previous day's
**anchor**: how many entries there were and the newest entry's hash, stored in the object store under `audit-anchors/`
(`latest.json` is the last clean check; one dated file per day). This catches what a hash chain alone cannot: entries
removed from the end. On any problem the platform administrator gets an email "ACTION REQUIRED: DDVS audit trail check
failed" and the backend log has an `AUDIT TRAIL PROBLEM` line. The "latest" anchor only moves forward after a clean check,
so a problem is reported every day until it is dealt with.

If you get that email: do not restart or "clean up" anything first. Run `python scripts/verify_audit_chain.py` in the backend
container, restore the latest backup into a scratch database and compare, and keep the dated anchors (they are evidence).

Never change `AUDIT_HMAC_KEY` on a system that already holds audit entries without putting the old key in
`AUDIT_HMAC_LEGACY_KEYS`; entries written with a key the verifier does not know look exactly like tampering. (A development
database showed this: its chain stops verifying at the entry written on the day the hashing changed, which is expected there
and is why a fresh production database should start clean.)

For tamper-proof anchors, use an object-store bucket with object lock for `MINIO_BUCKET`.
