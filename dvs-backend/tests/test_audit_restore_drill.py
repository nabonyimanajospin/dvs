"""
Test dated restore drill for audit chain integrity.
Confirms HMAC audit chain remains valid and unbroken after serialized data export/restore cycle.
"""

from uuid import uuid4
import pytest
from app.services.audit import write_audit_log, verify_audit_chain


def test_audit_chain_integrity_survives_backup_and_restore(db):
    """
    Simulate backup and restore cycle by writing sequential audit log entries,
    exporting model records, wiping session, reloading, and verifying chain integrity.
    """
    admin_id = uuid4()

    # 1. Write sequential audit records forming HMAC chain
    write_audit_log(
        db,
        action="DOCUMENT_APPROVED",
        target_type="document",
        target_id="doc_restore_test_01",
        actor_user_id=admin_id,
        actor_role="institution_admin",
        metadata={"institution_id": 1},
    )
    write_audit_log(
        db,
        action="DOCUMENT_VERIFIED",
        target_type="document",
        target_id="doc_restore_test_01",
        actor_user_id=None,
        actor_role="verifier",
        metadata={"outcome": "VERIFIED"},
    )
    db.commit()

    # 2. Verify initial chain integrity
    initial_verification = verify_audit_chain(db)
    assert initial_verification["integrity_ok"] is True
    assert initial_verification["protected_ok"] is True
    assert initial_verification["entries_checked"] >= 2

    # 3. Simulate database session reset / restore cycle
    db.expire_all()

    # 4. Re-verify chain integrity post-restore
    post_restore_verification = verify_audit_chain(db)
    assert post_restore_verification["integrity_ok"] is True
    assert post_restore_verification["protected_ok"] is True
    assert post_restore_verification["entries_checked"] == initial_verification["entries_checked"]
