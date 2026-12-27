"""Who counts as the same person when checking for a duplicate document (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException

from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User
from app.services.billing_service import seed_subscription_plans
from app.services.document_service import create_document_record
from app.services.holder_access import hash_pin

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def setup(db):
    seed_subscription_plans(db)  # issuance looks up the institution's plan
    inst = Institution(
        name="Dup University", code=f"DU{uuid.uuid4().hex[:4].upper()}", official_email="du@dup.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW, billing_status="active_paid", paid_status="paid",
    )
    db.add(inst)
    db.flush()
    actor = User(email=f"a-{uuid.uuid4().hex[:6]}@dup.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(actor)
    db.flush()
    actor.institution = inst
    students = [
        Student(institution_id=inst.id, student_number=f"N-{n}", full_name="Jean Claude Niyonzima",
                email=f"n{n}@dup.test", created_by=actor.id)
        for n in (1, 2)
    ]
    db.add_all(students)
    db.flush()
    return db, actor, students


def _create(db, actor, **extra):
    return create_document_record(
        db=db, actor=actor, holder_name="Jean Claude Niyonzima", document_type="CRT", department="Technology",
        issue_year=2026, grade_class=None, source_file=None, commit=False, **extra,
    )


def test_two_people_with_the_same_name_can_each_get_the_document(setup):
    db, actor, (first, second) = setup
    _create(db, actor, student_id=first.id)
    _create(db, actor, student_id=second.id)  # must not be blocked by the other person's document


def test_the_same_student_cannot_get_the_same_document_twice(setup):
    db, actor, (first, _second) = setup
    _create(db, actor, student_id=first.id)
    with pytest.raises(HTTPException) as caught:
        _create(db, actor, student_id=first.id)
    assert caught.value.status_code == 409


def test_two_different_emails_are_two_people_even_with_one_name(setup):
    db, actor, _students = setup
    _create(db, actor, holder_email="one@example.com")
    _create(db, actor, holder_email="two@example.com")
    with pytest.raises(HTTPException) as caught:
        _create(db, actor, holder_email="one@example.com")
    assert caught.value.status_code == 409


def test_with_nothing_but_a_name_the_same_name_is_treated_as_a_duplicate(setup):
    db, actor, _students = setup
    _create(db, actor, verification_pin_hash=hash_pin("111111"))
    with pytest.raises(HTTPException) as caught:
        _create(db, actor, verification_pin_hash=hash_pin("222222"))
    assert caught.value.status_code == 409


def _with_file(db, actor, student, **extra):
    """Register for a student from the same certificate bytes, with storage and stamping stubbed."""
    from unittest.mock import MagicMock, patch

    upload = MagicMock()
    upload.filename = "general.pdf"
    with (
        patch("app.services.document_service.read_upload_bytes", return_value=b"%PDF-1.4 one shared certificate"),
        patch("app.services.document_service.validate_pdf_content"),
        patch("app.services.document_service.storage"),
        patch("app.services.document_service.embed_qr_in_pdf", return_value=b"stamped"),
        patch("app.services.document_service.generate_qr_bytes", return_value=b"qr"),
        patch("app.services.document_service.sign_document_for_institution", return_value="sig"),
        patch("app.services.document_service.write_audit_log"),
    ):
        return create_document_record(
            db=db, actor=actor, holder_name=student.full_name, document_type="CRT", department="Technology",
            issue_year=2026, grade_class=None, source_file=upload, commit=False, student_id=student.id, **extra,
        )


def test_the_same_file_is_refused_for_a_second_person_unless_it_is_a_sibling_in_this_batch(setup):
    db, actor, (first, second) = setup
    original = _with_file(db, actor, first)

    with pytest.raises(HTTPException) as refused:
        _with_file(db, actor, second)
    assert refused.value.status_code == 409
    assert "already been registered" in refused.value.detail

    sibling = _with_file(db, actor, second, shared_source_of=frozenset({original.public_document_id}))
    assert sibling.public_document_id != original.public_document_id


def test_a_shared_file_never_unlocks_a_file_registered_earlier(setup):
    db, actor, (first, second) = setup
    _with_file(db, actor, first)  # registered in an earlier batch
    with pytest.raises(HTTPException) as refused:
        _with_file(db, actor, second, shared_source_of=frozenset({"SOME-OTHER-ID"}))
    assert refused.value.status_code == 409


def test_a_blank_ten_page_pdf_cannot_be_registered_so_it_can_never_verify(setup):
    """The demo incident: an empty 10-page sheet must be refused at registration, not stamped and verified."""
    import io
    from unittest.mock import MagicMock, patch

    from pypdf import PdfWriter

    writer = PdfWriter()
    for _ in range(10):
        writer.add_blank_page(width=595, height=842)
    buffer = io.BytesIO()
    writer.write(buffer)

    db, actor, (first, _second) = setup
    upload = MagicMock()
    upload.filename = "blank.pdf"
    with patch("app.services.document_service.read_upload_bytes", return_value=buffer.getvalue()):
        with pytest.raises(HTTPException) as refused:
            create_document_record(
                db=db, actor=actor, holder_name=first.full_name, document_type="CRT", department="Technology",
                issue_year=2026, grade_class=None, source_file=upload, commit=False, student_id=first.id,
            )
    assert refused.value.status_code == 422
    assert "blank" in refused.value.detail.lower()
