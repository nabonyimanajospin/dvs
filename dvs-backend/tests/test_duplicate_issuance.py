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
        Student(institution_id=inst.id, student_number=f"N-{n}", full_name="Jean Claude Niyonzima", created_by=actor.id)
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
    _create(db, actor)
    with pytest.raises(HTTPException) as caught:
        _create(db, actor)
    assert caught.value.status_code == 409
