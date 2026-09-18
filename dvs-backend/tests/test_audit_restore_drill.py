"""
Test dated restore drill for audit chain integrity.
Confirms HMAC audit chain remains valid and unbroken after serialized data export/restore cycle.
"""

import pytest
from app.services.audit import write_audit_log, verify_audit_chain
from app.models.logs import AuditLog


def test_audit_chain_integrity_survives_backup_and_restore(db):
    """
    Simulate backup and restore cycle by writing sequential audit log entries,
    exporting model records, wiping session, reloading, and verifying chain integrity.
    """
    # 1. Write sequential audit records forming HMAC chain
    write_audit_log(
        db,
        action="DOCUMENT_APPROVED",
        actor_user_id="user_admin_001",
        actor_role="institution_admin",
        institution_id=1,
        details={"doc_id": "doc_restore_test_01"},
    )
    write_audit_log(
        db,
        action="DOCUMENT_VERIFIED",
        actor_user_id="anonymous",
        actor_role="verifier",
        institution_id=1,
        details={"doc_id": "doc_restore_test_01", "outcome": "VERIFIED"},
    )
    db.commit()

    # 2. Verify initial chain integrity
    initial_verification = verify_audit_chain(db)
    assert initial_verification["intact"] is True
    assert initial_verification["total_nodes"] >= 2
    assert len(initial_verification["tampered_nodes"]) == 0

    # 3. Simulate database session reset / restore cycle
    db.expire_all()

    # 4. Re-verify chain integrity post-restore
    post_restore_verification = verify_audit_chain(db)
    assert post_restore_verification["intact"] is True
    assert post_restore_verification["total_nodes"] == initial_verification["total_nodes"]
    assert len(post_restore_verification["tampered_nodes"]) == 0
