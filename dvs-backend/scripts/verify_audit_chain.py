#!/usr/bin/env python
"""
Scheduled job to verify the audit log chain integrity.
Expected to run daily via cron or a scheduler.
If the chain is broken, it sends a high-priority email alert to the super admin.
"""
import os
import sys
import hashlib

# Ensure app is in path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models.logs import AuditLog
from app.services.email_service import send_admin_security_alert

def check_chain_integrity():
    db = SessionLocal()
    CHUNK = 500
    total_checked = 0
    broken_at = None
    prev_hash = None
    offset = 0

    try:
        while True:
            chunk = (
                db.query(AuditLog)
                .order_by(AuditLog.id.asc())
                .offset(offset)
                .limit(CHUNK)
                .all()
            )
            if not chunk:
                break
            for row in chunk:
                content = f"{prev_hash or 'GENESIS'}|{row.action}|{row.target_id or ''}|{row.metadata_json or ''}"
                expected = hashlib.sha256(content.encode()).hexdigest()
                if row.chain_hash != expected:
                    broken_at = row
                    break
                prev_hash = row.chain_hash
                total_checked += 1
            if broken_at:
                break
            offset += CHUNK

        if broken_at:
            subject = "DVS CRITICAL ALERT: Audit Chain Integrity Verification FAILED"
            body = f"""
            <h2>DVS Security Notification</h2>
            <p>The daily audit chain integrity check has <strong>FAILED</strong>.</p>
            <p>A log entry has been tampered with, modified, or deleted, causing a cryptographic hash mismatch.</p>
            <ul>
                <li><strong>Broken Entry ID:</strong> {broken_at.id}</li>
                <li><strong>Action:</strong> {broken_at.action}</li>
                <li><strong>Actor Role:</strong> {broken_at.actor_role or 'system'}</li>
                <li><strong>Timestamp:</strong> {broken_at.created_at.isoformat()}</li>
                <li><strong>Expected Hash:</strong> {expected}</li>
                <li><strong>Actual Hash:</strong> {broken_at.chain_hash}</li>
            </ul>
            <p><strong>Please investigate immediately.</strong> This indicates potential unauthorized database modification.</p>
            <br>
            <p>DDVS Security Engine</p>
            """
            print(f"Audit chain verification FAILED at ID {broken_at.id}. Sending alert to super admin.")
            send_admin_security_alert(subject, body)
            sys.exit(1)
        else:
            print(f"Audit chain verification succeeded. Checked {total_checked} entries successfully.")
            sys.exit(0)

    except Exception as e:
        print(f"Error during audit chain verification: {e}", file=sys.stderr)
        sys.exit(2)
    finally:
        db.close()

if __name__ == "__main__":
    check_chain_integrity()
