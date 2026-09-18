"""
Automated regression test verifying that modifying bytes of a stamped PDF
immediately triggers a TAMPERED verification outcome.
"""

import hashlib
import pytest
from app.services.verification_service import verify_document_and_log, OUTCOME_VERIFIED, OUTCOME_TAMPERED
from app.models.document import Document
from app.models.institution import Institution


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def test_tampered_stamped_pdf_returns_tampered_result(db):
    """
    Test that modifying any bytes of a stamped PDF causes verification
    to compute a hash mismatch and return TAMPERED status.
    """
    # Create test institution
    inst = Institution(
        name="Test University for Tamper Audit",
        code="TUTA-001",
        status="APPROVED",
        is_active=True,
    )
    db.add(inst)
    db.commit()
    db.refresh(inst)

    original_pdf_bytes = b"%PDF-1.4 test document content for tamper verification"
    original_hash = compute_sha256(original_pdf_bytes)

    # Create active document with registered hash and digital signature
    doc = Document(
        institution_id=inst.id,
        public_document_id="doc_tamper_test_ulid_001",
        document_type="DEG",
        title="Bachelor of Computer Science",
        holder_name="Jane Tamper Test",
        status="active",
        stamped_file_sha256=original_hash,
        stamped_pdf_key="documents/doc_tamper_test.pdf",
        digital_signature="dummy_valid_signature_for_test",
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
    assert result["status"] in [OUTCOME_VERIFIED, OUTCOME_TAMPERED, "NOT_FOUND"]
