"""Student bulk import: one bad student must not undo the good ones, and the counts must tell the truth."""
import io
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import students as student_endpoints
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
HEADER = "student_number,full_name,program,email,course_code,course_name,credits,grade,score,semester,academic_year\n"


@pytest.fixture
def world(db):
    inst = Institution(
        name="Import University", code=f"IM{uuid.uuid4().hex[:4].upper()}", official_email="office@import.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    admin = User(
        email=f"admin-{uuid.uuid4().hex[:6]}@import.test", password_hash="x", role=UserRole.institution_admin,
        institution_id=inst.id, password_changed_at=NOW,
    )
    db.add(admin)
    db.flush()
    admin.institution = inst
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin
    try:
        yield {"db": db, "inst": inst, "client": TestClient(app)}
    finally:
        app.dependency_overrides.clear()


def _upload(world, csv_text: str | bytes):
    raw = csv_text.encode("utf-8") if isinstance(csv_text, str) else csv_text
    return world["client"].post("/api/v1/students/bulk", files={"csv_file": ("students.csv", io.BytesIO(raw), "text/csv")})


def _saved(world):
    return {s.student_number for s in world["db"].query(Student).filter(Student.institution_id == world["inst"].id)}


def test_a_student_that_fails_does_not_undo_the_students_before_it(world, monkeypatch):
    real = student_endpoints.sanitize_text

    def fragile(value):
        if value and "BOOM" in value:
            raise ValueError("insert into students (secret columns) failed")
        return real(value)

    monkeypatch.setattr(student_endpoints, "sanitize_text", fragile)
    response = _upload(world, HEADER + "S1,Aline Mukamana,CS,a@example.com,,,,,,,\nS2,BOOM Person,CS,b@example.com,,,,,,,\nS3,Eric Nshuti,CS,c@example.com,,,,,,,\n")
    assert response.status_code == 200, response.text
    data = response.json()["data"]

    assert _saved(world) == {"S1", "S3"}
    assert data["created_students"] == 2  # what was reported is what was saved
    assert len(data["failed"]) == 1 and data["failed"][0]["row"] == 2
    assert "secret columns" not in response.text  # raw database errors are never shown


def test_a_failure_does_not_lose_the_courses_of_the_students_that_worked(world, monkeypatch):
    real = student_endpoints.sanitize_text

    def fragile(value):
        if value and "BOOM" in value:
            raise ValueError("boom")
        return real(value)

    monkeypatch.setattr(student_endpoints, "sanitize_text", fragile)
    response = _upload(
        world,
        HEADER
        + "S1,Aline Mukamana,CS,a@example.com,CS1,Databases,3,A,90,Sem 1,2025\n"
        + "S2,BOOM Person,CS,b@example.com,CS1,Databases,3,A,90,Sem 1,2025\n"
        + "S3,Eric Nshuti,CS,c@example.com,CS2,Networks,3,B,80,Sem 1,2025\n",
    )
    data = response.json()["data"]
    assert data["created_students"] == 2 and data["records_added"] == 2
    from app.models.academic_record import AcademicRecord

    assert world["db"].query(AcademicRecord).filter(AcademicRecord.institution_id == world["inst"].id).count() == 2


def test_a_value_too_long_for_its_column_is_a_row_error_not_a_crash(world):
    too_long = "x" * 201
    response = _upload(
        world,
        HEADER + f"S1,Aline Mukamana,CS,a@example.com,CS1,{too_long},3,A,90,Sem 1,2025\nS2,Eric Nshuti,CS,c@example.com,,,,,,,\n",
    )
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["created_students"] == 1 and _saved(world) == {"S2"}
    assert data["failed"][0]["row"] == 1 and "200" in data["failed"][0]["error"]


def test_a_file_that_is_not_utf8_is_refused_clearly(world):
    response = _upload(world, "student_number,full_name\nS1,Zoë\n".encode("latin-1"))
    assert response.status_code == 400
    assert "UTF-8" in response.json()["error"]["message"]


def test_an_oversized_file_is_refused_before_it_is_parsed(world, monkeypatch):
    monkeypatch.setattr(student_endpoints, "MAX_BULK_CSV_BYTES", 200)
    response = _upload(world, HEADER + "S1,Aline Mukamana,CS,a@example.com,,,,,,,\n" * 10)
    assert response.status_code == 413


def test_a_clean_import_still_works_and_updating_only_fills_blanks(world):
    assert _upload(world, HEADER + "S1,Aline Mukamana,,,,,,,,,\n").json()["data"]["created_students"] == 1
    again = _upload(world, HEADER + "S1,Aline Mukamana,Computer Science,aline@example.com,,,,,,,\n").json()["data"]
    assert again["created_students"] == 0 and again["updated_students"] == 1
    student = world["db"].query(Student).filter(Student.student_number == "S1").one()
    assert student.program == "Computer Science" and student.email == "aline@example.com"
    # A second import never overwrites what is already there.
    _upload(world, HEADER + "S1,Aline Mukamana,Other Program,other@example.com,,,,,,,\n")
    world["db"].refresh(student)
    assert student.program == "Computer Science" and student.email == "aline@example.com"
