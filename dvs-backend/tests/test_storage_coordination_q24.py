"""
Tests for Q24: Coordinating storage writes with database commit and rollback cleanup.

Ensures that if a database commit fails during document creation, approval, or attachment,
any staged or newly written object files in storage are cleaned up, preventing orphan objects.
"""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
import pytest
from fastapi import UploadFile

from app.models.enums import DocumentStatus, UserRole, InstitutionStatus
from app.services.document_service import (
    create_document_record,
    approve_document_record,
    attach_source_pdf_to_pending_document,
)


def _make_institution(inst_id=None):
    return SimpleNamespace(
        id=inst_id or uuid4(),
        code="AUCA",
        status=InstitutionStatus.approved,
        name="Test Institution",
        official_email="admin@test.ac.rw",
    )


def _make_user(role=UserRole.institution_admin, inst_id=None):
    inst = _make_institution(inst_id)
    return SimpleNamespace(
        id=uuid4(),
        email="admin@test.ac.rw",
        role=role,
        institution_id=inst.id,
        institution=inst,
        is_active=True,
    )


def test_create_document_cleans_up_storage_on_commit_failure():
    """Q24: If db.commit() fails during create_document, newly saved storage files must be deleted."""
    actor = _make_user(UserRole.institution_admin)

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = None
    mock_db.commit.side_effect = RuntimeError("Simulated DB commit crash")

    mock_storage = MagicMock()

    dummy_pdf_bytes = b"%PDF-1.4 dummy valid-looking pdf data for testing storage coordination"

    mock_file = MagicMock(spec=UploadFile)
    mock_file.filename = "certificate.pdf"
    mock_file.file = MagicMock()

    with patch("app.services.billing_service.assert_can_issue_document"), \
         patch("app.services.document_service.storage", return_value=mock_storage), \
         patch("app.services.document_service.read_upload_bytes", return_value=dummy_pdf_bytes), \
         patch("app.services.document_service.validate_pdf_content"), \
         patch("app.services.billing_service.assert_can_issue_document"), \
         patch("app.services.trial_service.check_issuance_permitted"), \
         patch("app.services.trial_service.atomic_increment_document_count"), \
         patch("app.services.document_service.write_audit_log"), \
         patch("app.services.audit.write_audit_log"), \
         patch("app.services.document_service.generate_qr_bytes", return_value=b"fake_qr"), \
         patch("app.services.document_service._stamp_pdf_or_raise", return_value=("stamped_doc.pdf", "sha256stamped")), \
         patch("app.services.document_service.sign_document_for_institution", return_value="fake_sig"):

        with pytest.raises(RuntimeError, match="Simulated DB commit crash"):
            create_document_record(
                db=mock_db,
                actor=actor,
                holder_name="Student One",
                holder_email="one@example.com",
                document_type="DEG",
                department="Computer Science",
                issue_year=2025,
                grade_class="First Class",
                source_file=mock_file,
                commit=True,
            )

        # Verify rollback was called
        mock_db.rollback.assert_called_once()

        # Verify storage.delete was invoked to clean up staged files
        assert mock_storage.delete.called
        deleted_keys = [call[0][0] for call in mock_storage.delete.call_args_list]
        assert any("certificate.pdf" in k or "original" in k for k in deleted_keys)
        assert any("stamped" in k for k in deleted_keys)


def test_approve_document_cleans_up_stamped_pdf_on_commit_failure():
    """Q24: If db.commit() fails during approve_document_record, the newly stamped PDF must be deleted."""
    actor = _make_user(UserRole.institution_admin)
    inst = actor.institution

    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2025-001",
        institution_id=inst.id,
        institution=inst,
        holder_name="Student To Approve",
        document_type="DEG",
        department="Computer Science",
        issue_year=2025,
        grade_class="First Class",
        status=DocumentStatus.pending_approval,
        file_object_key="doc_original.pdf",
        file_sha256="original_hash",
        stamped_pdf_key=None,
        stamped_file_sha256=None,
        student=None,
        document_metadata={},
        created_by=uuid4(),
    )

    mock_db = MagicMock()

    def mock_query(model):
        m = MagicMock()
        model_name = getattr(model, "__name__", str(model))
        if "Institution" in model_name:
            m.filter.return_value.with_for_update.return_value.first.return_value = inst
            m.filter.return_value.first.return_value = inst
        else:
            m.filter.return_value.with_for_update.return_value.first.return_value = doc
            m.filter.return_value.first.return_value = doc
        return m

    mock_db.query.side_effect = mock_query
    mock_db.commit.side_effect = RuntimeError("Simulated approval DB commit failure")

    mock_storage = MagicMock()
    mock_storage.read.return_value = b"%PDF-1.4 dummy source pdf"

    with patch("app.services.billing_service.assert_can_issue_document"), \
         patch("app.services.document_service.storage", return_value=mock_storage), \
         patch("app.services.document_service.sha256_bytes", return_value="original_hash"), \
         patch("app.services.document_service.validate_pdf_content"), \
         patch("app.services.document_service.generate_qr_bytes", return_value=b"fake_qr"), \
         patch("app.services.document_service._stamp_pdf_or_raise", return_value=("AUCA-DEG-2025-001_stamped.pdf", "hash_stamped")), \
         patch("app.services.document_service.sign_document_for_institution", return_value="fake_sig"), \
         patch("app.services.document_service.write_audit_log"), \
         patch("app.services.audit.write_audit_log"), \
         patch("app.services.trial_service.check_issuance_permitted"), \
         patch("app.services.trial_service.atomic_increment_document_count"):

        with pytest.raises(RuntimeError, match="Simulated approval DB commit failure"):
            approve_document_record(
                db=mock_db,
                actor=actor,
                public_document_id="AUCA-DEG-2025-001",
                commit=True,
            )

        # Verify rollback was called
        mock_db.rollback.assert_called_once()

        # Verify storage delete was called for the stamped PDF
        mock_storage.delete.assert_called_once_with("stamped/AUCA-DEG-2025-001_stamped.pdf")


def test_attach_source_pdf_cleans_up_storage_on_commit_failure():
    """Q24: If db.commit() fails during attach_source_pdf, the uploaded source file must be deleted."""
    actor = _make_user(UserRole.institution_admin)
    inst = actor.institution

    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2025-ATTACH",
        institution_id=inst.id,
        institution=inst,
        holder_name="Student Attach",
        status=DocumentStatus.pending_approval,
        stamped_pdf_key=None,
        file_object_key=None,
    )

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [
        doc,   # first query: find document to attach to
        None,  # second query: check existing_pdf duplicate
    ]
    mock_db.commit.side_effect = RuntimeError("Simulated attach DB commit failure")

    mock_storage = MagicMock()

    mock_file = MagicMock(spec=UploadFile)
    mock_file.filename = "new_source.pdf"

    with patch("app.services.billing_service.assert_can_issue_document"), \
         patch("app.services.document_service.storage", return_value=mock_storage), \
         patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 dummy"), \
         patch("app.services.document_service.validate_pdf_content"), \
         patch("app.services.document_service.write_audit_log"), \
         patch("app.services.audit.write_audit_log"), \
         patch("app.services.document_service.sha256_bytes", return_value="hash_new_pdf"):

        with pytest.raises(RuntimeError, match="Simulated attach DB commit failure"):
            attach_source_pdf_to_pending_document(
                db=mock_db,
                actor=actor,
                public_document_id="AUCA-DEG-2025-ATTACH",
                source_file=mock_file,
                commit=True,
            )

        mock_db.rollback.assert_called_once()
        assert mock_storage.delete.called
        deleted_key = mock_storage.delete.call_args[0][0]
        assert "new_source.pdf" in deleted_key
