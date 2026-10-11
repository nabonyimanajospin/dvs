"""Student numbers: optional when registering, and handed out in order when left blank (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.enums import UserRole
from app.models.student import Student
from app.models.user import User
from app.schemas.student import StudentRegister
from app.services.student_numbers import next_student_number

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _form(**overrides):
    data = {"full_name": "Aline Mukamana", "program": "Computer Science", "level": "Certificate", "email": "aline@example.com"}
    data.update(overrides)
    return data


def test_name_course_level_and_email_are_required_and_the_number_is_not():
    assert StudentRegister(**_form()).student_number is None
    assert StudentRegister(**_form(student_number="   ")).student_number is None  # blank means automatic
    assert StudentRegister(**_form(student_number=" X-9 ")).student_number == "X-9"
    for missing in ("full_name", "program", "level", "email"):
        data = _form()
        del data[missing]
        with pytest.raises(ValidationError):
            StudentRegister(**data)


@pytest.fixture
def institution(db):
    inst = Institution(name="Numbers Test", code=f"N{uuid.uuid4().hex[:5].upper()}", official_email="n@n.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@numbers.example.com", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(admin)
    db.flush()
    inst.admin_id = admin.id  # remembered for the helper below
    return inst


def _student(db, inst, number):
    db.add(Student(institution_id=inst.id, student_number=number, full_name="X Y", created_by=inst.admin_id))
    db.flush()


def test_numbers_start_at_one_and_keep_counting(db, institution):
    first = next_student_number(db, institution.id)
    assert first == f"{institution.code}-00001"
    _student(db, institution, first)
    second = next_student_number(db, institution.id)
    assert second == f"{institution.code}-00002"
    _student(db, institution, second)
    assert next_student_number(db, institution.id) == f"{institution.code}-00003"


def test_numbers_the_institution_typed_itself_do_not_confuse_the_counter(db, institution):
    _student(db, institution, "KLI-STU-2022-0047")
    _student(db, institution, f"{institution.code}-00007")
    _student(db, institution, f"{institution.code}-ABC")
    assert next_student_number(db, institution.id) == f"{institution.code}-00008"


def test_a_removed_number_is_never_handed_out_twice_while_a_higher_one_exists(db, institution):
    _student(db, institution, f"{institution.code}-00001")
    _student(db, institution, f"{institution.code}-00003")  # 00002 was deleted
    assert next_student_number(db, institution.id) == f"{institution.code}-00004"
