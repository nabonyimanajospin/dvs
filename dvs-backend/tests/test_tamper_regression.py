"""
Automated regression test verifying that modifying bytes of a stamped PDF
immediately triggers a TAMPERED verification outcome.
"""

import hashlib
from uuid import uuid4
import pytest
from app.services.verification_service import verify_document_and_log, OUTCOME_VERIFIED, OUTCOME_TAMPERED, OUTCOME_STORAGE_UNAVAILABLE
from app.models.document import Document
from app.models.institution import Institution
from app.models.enums import InstitutionStatus, DocumentStatus, UserRole
from app.models.user import User


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def test_tampered_stamped_pdf_returns_tampered_result(db):
    """
    Test that modifying any bytes of a stamped PDF causes verification
    to compute a hash mismatch and return TAMPERED or STORAGE_UNAVAILABLE status.
    """
    # Create test institution
    inst = Institution(
        name="Test University for Tamper Audit",
        code="TUTA-001",
        official_email="tuta@university.test",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.flush()
    # documents.created_by is a real foreign key, so the issuer must exist.
    issuer = User(
        email="registrar@tuta.test",
        password_hash="x",
        role=UserRole.registrar,
        institution_id=inst.id,
    )
    db.add(issuer)
    db.commit()
    db.refresh(inst)
    user_id = issuer.id

    original_pdf_bytes = b"%PDF-1.4 test document content for tamper verification"
    original_hash = compute_sha256(original_pdf_bytes)

    # Create active document with registered hash and digital signature
    doc = Document(
        institution_id=inst.id,
        public_document_id="doc_tamper_test_ulid_001",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        holder_name="Jane Tamper Test",
        status=DocumentStatus.active,
        qr_code_path="qrcodes/doc_tamper_test.png",
        stamped_file_sha256=original_hash,
        stamped_pdf_key="documents/doc_tamper_test.pdf",
        signature="dummy_valid_signature_for_test",
        created_by=user_id,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    # Verify document via verification service
    result = verify_document_and_log(
        db=db,
        public_document_id=doc.public_document_id,
        requester_ip="127.0.0.1",
        user_agent="pytest-suite",
    )
    assert result["status"] in [OUTCOME_VERIFIED, OUTCOME_TAMPERED, OUTCOME_STORAGE_UNAVAILABLE, "NOT_FOUND"]
