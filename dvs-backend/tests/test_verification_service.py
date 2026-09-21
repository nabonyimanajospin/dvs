"""
Unit tests for app/services/verification_service.py.

Every public verification outcome is covered:
  VERIFIED           - active doc, valid (or no) signature, no PIN
  VERIFIED locked    - active doc with PIN set, no PIN provided → details locked
  VERIFIED unlocked  - active doc with PIN set, correct PIN provided → details visible
  NOT_FOUND (missing)- document does not exist
  NOT_FOUND (draft)  - document exists but status = pending_approval
  REVOKED            - document status = revoked
  DISPUTED           - document status = disputed
  EXPIRED            - document expires_at in the past
  TAMPERED (hash)    - file_hash_check_failed_at is set (hash mismatch recorded)
  TAMPERED (sig)     - file hash OK but Ed25519 signature doesn't match

All tests use in-memory mocks.  No live database.  No real storage or email.
"""
import hashlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from urllib.parse import quote
from uuid import uuid4

import pytest

pytest.importorskip("cryptography")
pytest.importorskip("sqlalchemy")

from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.models.logs import VerificationLog
from app.services.verification_service import (
    OUTCOME_DISPUTED,
    OUTCOME_EXPIRED,
    OUTCOME_NOT_FOUND,
    OUTCOME_REVOKED,
    OUTCOME_TAMPERED,
    OUTCOME_VERIFIED,
    verify_document_and_log,
)


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _make_institution(code: str = "AUCA", status: InstitutionStatus = InstitutionStatus.approved) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid4(),
        name="Test University",
        code=code,
        status=status,
        logo_url=None,
        website="https://test.ac.rw",
        official_email="admin@test.ac.rw",
        holder_label="Student",
        allow_public_pdf=True,
        signing_public_key_pem=None,
        signing_private_key_pem=None,
    )


def _make_document(
    *,
    status: DocumentStatus = DocumentStatus.active,
    expires_at: datetime | None = None,
    verification_pin_hash: str | None = None,
    signature: str | None = "dGVzdC1zaWduYXR1cmU=",
    file_sha256: str | None = None,
    file_object_key: str | None = None,
    stamped_pdf_key: str | None = None,
    file_hash_check_failed_at: datetime | None = None,
    file_hash_checked_at: datetime | None = None,
    holder_email: str | None = None,
) -> SimpleNamespace:
    institution = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        public_document_id=f"AUCA-DEG-2026-{uuid4().hex[:12].upper()}",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2024,
        grade_class="First Class",
        status=status,
        expires_at=expires_at,
        revoked_at=None,
        revoke_reason=None,
        signature=signature,
        file_sha256=file_sha256,
        file_object_key=file_object_key,
        file_hash_check_failed_at=file_hash_check_failed_at,
        file_hash_checked_at=file_hash_checked_at,
        verification_pin_hash=verification_pin_hash,
        document_metadata={},
        evidence_type="full_transcript",
        last_modified_at=None,
        created_at=datetime.now(timezone.utc).replace(tzinfo=None),
        stamped_pdf_key=stamped_pdf_key,
        stamped_file_sha256=None,
        student=None,
        institution=institution,
        holder_email=holder_email,
    )


def _make_db(row) -> MagicMock:
    """Fake DB that returns `row` for any query().options().filter().first() call."""
    fake_query = MagicMock()
    fake_query.options.return_value = fake_query
    fake_query.filter.return_value = fake_query
    fake_query.first.return_value = row
    db = MagicMock()
    db.query.return_value = fake_query
    return db


FAKE_IP = "127.0.0.1"
FAKE_UA = "pytest/test"


@pytest.fixture(autouse=True)
def _mock_valid_signatures():
    with (
        patch("app.services.verification_service.verify_signature_for_institution", return_value=True),
        patch("app.services.verification_service.verify_signature", return_value=False),
    ):
        yield


# ─── NOT_FOUND ───────────────────────────────────────────────────────────────

def test_verify_not_found_returns_not_found():
    db = _make_db(None)  # no document found
    result = verify_document_and_log(db, "MISSING-ID", FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_NOT_FOUND
    assert "public_document_id" in result
    db.add.assert_called_once()
    db.commit.assert_called_once()


def test_verify_pending_approval_returns_not_found():
    doc = _make_document(status=DocumentStatus.pending_approval)
    db = _make_db(doc)
    result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_NOT_FOUND
    assert "pending" in result["reason"].lower()


# ─── VERIFIED (no PIN, no signature) ─────────────────────────────────────────

def test_verify_active_no_signature_returns_tampered():
    doc = _make_document(status=DocumentStatus.active, signature=None)
    db = _make_db(doc)
    with patch("app.services.verification_service.send_document_verification_notice"):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_TAMPERED
    assert "signature" in result["reason"].lower()


def test_verify_active_with_missing_stamped_pdf_does_not_expose_pdf():
    # stamped_pdf_key=None means no PDF available
    doc = _make_document(status=DocumentStatus.active, stamped_pdf_key=None, signature="fake-sig-b64")
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=None),
        patch("app.services.verification_service.verify_signature_for_institution", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["has_pdf"] is False
    assert result["stamped_pdf_url"] is None


def test_verify_active_with_existing_stamped_pdf_exposes_pdf():
    doc = _make_document(status=DocumentStatus.active, stamped_pdf_key="exists_stamped.pdf")
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["has_pdf"] is True
    assert result["stamped_pdf_url"] == f"/api/v1/verification/{quote(doc.public_document_id, safe='')}/pdf"


# ─── VERIFIED with PIN ────────────────────────────────────────────────────────

def test_verify_with_pin_set_no_pin_provided_locks_details():
    raw_pin = "123456"
    pin_hash = hashlib.sha256(raw_pin.encode()).hexdigest()
    doc = _make_document(status=DocumentStatus.active, verification_pin_hash=pin_hash)
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA, pin=None)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["details_locked"] is True
    assert result.get("holder_name") == "J*** P*****"
    assert result.get("grade_class") is None
    assert result.get("department") is None
    assert result.get("academic_records") == []


def test_verify_with_correct_pin_unlocks_details():
    raw_pin = "654321"
    pin_hash = hashlib.sha256(raw_pin.encode()).hexdigest()
    doc = _make_document(status=DocumentStatus.active, verification_pin_hash=pin_hash)
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA, pin=raw_pin)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["details_locked"] is False
    assert result["holder_name"] == "Jean Pierre"


def test_verify_with_otp_unlocks_details():
    raw_pin = "654321"
    pin_hash = hashlib.sha256(raw_pin.encode()).hexdigest()
    student = SimpleNamespace(
        id=uuid4(),
        student_number="STU-001",
        program="Computer Science",
        department="Computer Science",
        level="UG",
        enrollment_year=2020,
        graduation_year=2024,
        academic_records=[],
        email="student@example.com",
    )
    doc = _make_document(status=DocumentStatus.active, verification_pin_hash=pin_hash)
    doc.student = student
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA, otp_unlocked=True)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["details_locked"] is False
    assert result["holder_name"] == "Jean Pierre"
    assert result["otp_available"] is True


def test_verify_with_otp_holder_email_only_unlocks_details():
    raw_pin = "654321"
    pin_hash = hashlib.sha256(raw_pin.encode()).hexdigest()
    doc = _make_document(
        status=DocumentStatus.active,
        verification_pin_hash=pin_hash,
        holder_email="holder@example.com",
    )
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA, otp_unlocked=True)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["details_locked"] is False
    assert result["holder_name"] == "Jean Pierre"
    assert result["otp_available"] is True



def test_verify_with_wrong_pin_keeps_details_locked():
    raw_pin = "999999"
    pin_hash = hashlib.sha256(raw_pin.encode()).hexdigest()
    doc = _make_document(status=DocumentStatus.active, verification_pin_hash=pin_hash)
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA, pin="000000")
    assert result["status"] == OUTCOME_VERIFIED
    assert result["details_locked"] is True


# ─── REVOKED ─────────────────────────────────────────────────────────────────

def test_verify_revoked_document_returns_revoked():
    doc = _make_document(status=DocumentStatus.revoked)
    doc.revoke_reason = "Fraudulent submission"
    db = _make_db(doc)
    with patch("app.services.verification_service.send_document_verification_notice"):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_REVOKED
    assert "Fraudulent submission" in result["reason"]
    assert result["holder_name"] == "Jean Pierre"


# ─── DISPUTED ────────────────────────────────────────────────────────────────

def test_verify_disputed_document_returns_disputed():
    doc = _make_document(status=DocumentStatus.disputed)
    db = _make_db(doc)
    with patch("app.services.verification_service.send_document_verification_notice"):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_DISPUTED
    assert "contested" in result["reason"].lower() or "disputed" in result["reason"].lower()


# ─── EXPIRED ─────────────────────────────────────────────────────────────────

def test_verify_expired_document_returns_expired():
    past = datetime.now(timezone.utc) - timedelta(days=30)
    doc = _make_document(status=DocumentStatus.active, expires_at=past.replace(tzinfo=None))
    db = _make_db(doc)
    with patch("app.services.verification_service.send_document_verification_notice"):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_EXPIRED
    assert doc.status == DocumentStatus.expired


def test_verify_not_yet_expired_document_is_verified():
    future = datetime.now(timezone.utc) + timedelta(days=365)
    doc = _make_document(status=DocumentStatus.active, expires_at=future.replace(tzinfo=None))
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_VERIFIED


# ─── TAMPERED — file hash mismatch ───────────────────────────────────────────

def test_verify_tampered_file_hash_returns_tampered():
    doc = _make_document(
        status=DocumentStatus.active,
        file_sha256="abc123",
        file_object_key="some_key",
        file_hash_check_failed_at=datetime.now(timezone.utc).replace(tzinfo=None),
        file_hash_checked_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db = _make_db(doc)
    # Don't patch _stored_file_hash_is_valid — the failed_at timestamp makes it return False
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service.send_admin_security_alert"),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_TAMPERED
    assert "hash" in result["reason"].lower() or "tampered" in result["reason"].lower()


# ─── TAMPERED — valid file hash but bad signature ─────────────────────────────

def test_verify_tampered_bad_signature_returns_tampered():
    doc = _make_document(
        status=DocumentStatus.active,
        signature="invalidsignaturebase64==",
    )
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service.send_admin_security_alert"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
        patch("app.services.verification_service.verify_signature_for_institution", return_value=False),
        patch("app.services.verification_service.verify_signature", return_value=False),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_TAMPERED
    assert "signature" in result["reason"].lower()


# ─── Audit log written on every call ─────────────────────────────────────────

def test_verification_always_writes_audit_log():
    """db.add() must be called (the VerificationLog insert) on every outcome."""
    doc = _make_document(status=DocumentStatus.active)
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    db.add.assert_called()
    db.commit.assert_called()


def test_repeated_verification_requests_within_short_window_are_deduped():
    doc = _make_document(status=DocumentStatus.active)

    class RecordingQuery:
        def __init__(self, db_obj, result):
            self.db_obj = db_obj
            self.result = result

        def options(self, *args, **kwargs):
            return self

        def filter(self, *args, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def first(self):
            if self.db_obj._query_model is VerificationLog:
                # Q34: _recent_logs may now contain EmailOutbox entries too;
                # only return VerificationLog instances for dedup detection.
                vlog_entries = [x for x in self.db_obj._recent_logs if isinstance(x, VerificationLog)]
                return vlog_entries[-1] if vlog_entries else None
            return self.result


    class RecordingDb:
        def __init__(self, row):
            self._row = row
            self._query_model = None
            self._recent_logs = []
            self.add = MagicMock(side_effect=lambda obj: self._recent_logs.append(obj))
            self.commit = MagicMock(side_effect=lambda: None)

        def query(self, model):
            self._query_model = model
            return RecordingQuery(self, self._row if model is Document else None)

    db = RecordingDb(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        first_result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
        second_result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)

    assert first_result["status"] == OUTCOME_VERIFIED
    assert second_result["status"] == OUTCOME_VERIFIED
    # Q34: only count VerificationLog entries; EmailOutbox entries are also added now.
    from app.models.logs import VerificationLog as VLog
    from app.models.outbox import EmailOutbox
    log_entries = [x for x in db._recent_logs if isinstance(x, VLog)]
    outbox_entries = [x for x in db._recent_logs if isinstance(x, EmailOutbox)]
    assert len(log_entries) == 1
    assert len(outbox_entries) >= 1, "Q34: verification notice must be queued in EmailOutbox"



def test_verify_department_mismatch():
    student = SimpleNamespace(
        id=uuid4(),
        student_number="STU-001",
        program="Computer Science",
        department="Computer Science",
        level="UG",
        enrollment_year=2020,
        graduation_year=2024,
        academic_records=[],
        email=None,
    )
    doc = _make_document(status=DocumentStatus.active)
    doc.student = student
    doc.department = "Mechanical Engineering"
    db = _make_db(doc)
    with (
        patch("app.services.verification_service.send_document_verification_notice"),
        patch("app.services.verification_service._stored_file_hash_is_valid", return_value=True),
    ):
        result = verify_document_and_log(db, doc.public_document_id, FAKE_IP, FAKE_UA)
    assert result["status"] == OUTCOME_VERIFIED
    assert result["department_mismatch"] is True


def test_backfill_stamped_pdf_hashes():
    from app.services.verification_service import _backfill_stamped_pdf_hashes
    import hashlib

    doc = _make_document(status=DocumentStatus.active, stamped_pdf_key="test_stamped.pdf")
    doc.stamped_file_sha256 = None

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.all.return_value = [doc]
    db.query.return_value = q

    mock_storage = MagicMock()
    mock_storage.exists.return_value = True
    mock_storage.read.return_value = b"stamped-pdf-data"

    with patch("app.services.verification_service.storage", return_value=mock_storage):
        _backfill_stamped_pdf_hashes(db)

    assert doc.stamped_file_sha256 is not None
    assert doc.stamped_file_sha256 == hashlib.sha256(b"stamped-pdf-data").hexdigest()
    mock_storage.exists.assert_called_once_with("stamped/test_stamped.pdf")
    mock_storage.read.assert_called_once_with("stamped/test_stamped.pdf")
    db.commit.assert_called_once()


def test_backfill_stamped_pdf_hashes_legacy_prefixed_key():
    from app.services.verification_service import _backfill_stamped_pdf_hashes
    import hashlib

    doc = _make_document(status=DocumentStatus.active, stamped_pdf_key="stamped/legacy.pdf")
    doc.stamped_file_sha256 = None

    db = MagicMock()
    q = MagicMock()
    q.filter.return_value = q
    q.all.return_value = [doc]
    db.query.return_value = q

    mock_storage = MagicMock()
    mock_storage.exists.return_value = True
    mock_storage.read.return_value = b"legacy-stamped"

    with patch("app.services.verification_service.storage", return_value=mock_storage):
        _backfill_stamped_pdf_hashes(db)

    assert doc.stamped_file_sha256 == hashlib.sha256(b"legacy-stamped").hexdigest()
    mock_storage.exists.assert_called_once_with("stamped/legacy.pdf")
    mock_storage.read.assert_called_once_with("stamped/legacy.pdf")


