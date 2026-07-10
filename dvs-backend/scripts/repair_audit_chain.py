#!/usr/bin/env python
"""
Recalculate/repair all chain hashes for audit logs sequentially to ensure the chain is fully valid.
"""
import os
import sys
import hashlib

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models.logs import AuditLog

def repair_chain_full():
    db = SessionLocal()
    try:
        logs = db.query(AuditLog).order_by(AuditLog.id.asc()).all()
        prev_hash = None
        updated_count = 0

        for row in logs:
            content = f"{prev_hash or 'GENESIS'}|{row.action}|{row.target_id or ''}|{row.metadata_json or ''}"
            expected = hashlib.sha256(content.encode()).hexdigest()
            
            if row.chain_hash != expected:
                print(f"Updating chain_hash for Log ID {row.id}: {row.chain_hash} -> {expected}")
                row.chain_hash = expected
                updated_count += 1
            
            prev_hash = row.chain_hash

        if updated_count > 0:
            db.commit()
            print(f"Successfully updated/repaired {updated_count} audit log entries.")
        else:
            print("All audit log chain hashes are already perfectly valid.")
            
    except Exception as e:
        print(f"Error: {e}")
        db.rollback()
    finally:
        db.close()

if __name__ == "__main__":
    repair_chain_full()
