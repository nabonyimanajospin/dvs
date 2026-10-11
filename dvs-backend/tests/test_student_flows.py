"""
Tests for student registration, academic records, and bulk student CSV import.

What is tested here:
  UNIT — service logic via TestClient with mocked DB:
    - Register student → success returns student data
    - Duplicate student number → 409
    - Auditor cannot register student → 403
    - Get student → 200 with data
    - Get student from different institution → 404
    - Add academic record → success
    - Delete academic record → success
    - Delete non-existent academic record → 404

  INTEGRATION — bulk student CSV endpoint:
    - Empty CSV → error
    - Missing required columns → error
    - Invalid email → row fails
    - Invalid date_of_birth format → row fails
    - graduation_year before enrollment_year → row fails
    - Valid CSV with two students and academic records → correct counts
    - Duplicate student_number in CSV → second row upserts (updates)
"""

import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from datetime import date, datetime, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import students as student_endpoints
from app.models.enums import UserRole, InstitutionStatus


# ─── Helpers ─────────────────────────────────────────────────────────────────

def _make_institution():
    return SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        status=InstitutionStatus.approved,
        name="Test University",
        official_email="admin@test.ac.rw",
        has_students=True,
        has_courses=True,
        has_grades=True,
        terms_agreed_at=datetime.now(timezone.utc),
    )


def _make_actor(role=UserRole.institution_admin):
    inst = _make_institution()
    return SimpleNamespace(
        id=uuid4(),
        role=role,
        institution_id=inst.id,
        institution=inst,
        password_changed_at=datetime.now(timezone.utc),
    )


def _make_student(institution_id):
    return SimpleNamespace(
        id=uuid4(),
        institution_id=institution_id,
        student_number="22001234",
        full_name="Jean Pierre Habimana",
        national_id=None,
        date_of_birth=None,
        email="jean@example.com",
        phone=None,
        program="BSc Computer Science",
        department="School of Computing",
        level="Undergraduate",
        enrollment_year=2022,
        graduation_year=2026,
        created_by=uuid4(),
        created_at=datetime(2026, 1, 1, 0, 0, 0),
        academic_records=[],
    )


def _make_record(student_id):
    return SimpleNamespace(
        id=uuid4(),
        student_id=student_id,
        institution_id=uuid4(),
        course_code="CS301",
        course_name="Database Systems",
        credits=3,
        grade="A",
        score=85.0,
        semester="Semester 1",
        academic_year="2025-2026",
        created_by=uuid4(),
        created_at=datetime(2026, 1, 1, 0, 0, 0),
    )


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


# ─── Student registration ─────────────────────────────────────────────────────

def test_register_student_success(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None  # no duplicate
    db = MagicMock()
    db.query.return_value = q
    db.refresh = lambda s: None

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    with patch("app.api.v1.endpoints.students.write_audit_log"):
        with patch("app.api.v1.endpoints.students.StudentOut.model_validate", return_value=student):
            response = client.post(
                "/api/v1/students",
                json={
                    "student_number": "22001234",
                    "email": "jean.pierre@example.com",
                    "full_name": "Jean Pierre Habimana",
                    "program": "BSc Computer Science",
                    "department": "School of Computing",
                    "level": "Undergraduate",
                    "enrollment_year": 2022,
                    "graduation_year": 2026,
                    "email": "jean@example.com",
                },
            )

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True


def test_register_student_duplicate_number_returns_409(client):
    actor = _make_actor(role=UserRole.institution_admin)
    existing = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = existing  # duplicate found
    db = MagicMock()
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    response = client.post(
        "/api/v1/students",
        json={
            "student_number": "22001234",
            "full_name": "Jean Pierre",
            "email": "jean.pierre@example.com",
            "program": "BSc Computer Science",
            "level": "Undergraduate",
        },
    )
    assert response.status_code == 409
    body = response.json()
    assert body["success"] is False
    assert "22001234" in body["error"]["message"]


def test_auditor_cannot_register_student(client):
    actor = _make_actor(role=UserRole.auditor)
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    response = client.post(
        "/api/v1/students",
        json={"student_number": "22001234", "full_name": "Jean"},
    )
    assert response.status_code == 403


def test_get_student_success(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = student
    db = MagicMock()
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    with patch("app.api.v1.endpoints.students.StudentOut.model_validate", return_value=student):
        response = client.get(f"/api/v1/students/{student.id}")

    assert response.status_code == 200
    assert response.json()["success"] is True


def test_get_student_not_found_returns_404(client):
    actor = _make_actor(role=UserRole.institution_admin)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None  # not found
    db = MagicMock()
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    response = client.get(f"/api/v1/students/{uuid4()}")
    assert response.status_code == 404


# ─── Academic records ─────────────────────────────────────────────────────────

def test_add_academic_record_success(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)
    record = _make_record(student.id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = student
    q.order_by.return_value = q
    q.all.return_value = []
    db = MagicMock()
    db.query.return_value = q
    db.refresh = lambda r: None

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    with (
        patch("app.api.v1.endpoints.students.write_audit_log"),
        patch("app.api.v1.endpoints.students.AcademicRecordOut.model_validate", return_value=record),
    ):
        response = client.post(
            f"/api/v1/students/{student.id}/records",
            json={
                "course_name": "Database Systems",
                "course_code": "CS301",
                "credits": 3,
                "grade": "A",
                "score": 85.0,
                "semester": "Semester 1",
                "academic_year": "2025-2026",
            },
        )

    assert response.status_code == 200
    assert response.json()["success"] is True


def test_delete_academic_record_success(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)
    record = _make_record(student.id)

    call_count = {"n": 0}

    def side_effect_query(*args):
        call_count["n"] += 1
        q = MagicMock()
        q.filter.return_value = q
        if call_count["n"] == 1:
            q.first.return_value = student
        else:
            q.first.return_value = record
        return q

    db = MagicMock()
    db.query.side_effect = side_effect_query

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    with patch("app.api.v1.endpoints.students.write_audit_log"):
        response = client.delete(f"/api/v1/students/{student.id}/records/{record.id}")

    assert response.status_code == 200
    body = response.json()
    assert body["data"]["status"] == "deleted"


def test_delete_nonexistent_academic_record_returns_404(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)

    call_count = {"n": 0}

    def side_effect_query(*args):
        call_count["n"] += 1
        q = MagicMock()
        q.filter.return_value = q
        if call_count["n"] == 1:
            q.first.return_value = student
        else:
            q.first.return_value = None  # record not found
        return q

    db = MagicMock()
    db.query.side_effect = side_effect_query

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    response = client.delete(f"/api/v1/students/{student.id}/records/{uuid4()}")
    assert response.status_code == 404


# ─── Bulk student CSV import ──────────────────────────────────────────────────

def test_student_bulk_empty_csv_returns_error(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("empty.csv", b"", "text/csv")},
    )
    body = response.json()
    assert body["success"] is True
    assert "empty" in body["data"]["failed"][0]["error"].lower() or "headers" in body["data"]["failed"][0]["error"].lower()


def test_student_bulk_missing_required_columns(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    csv = b"student_number\n22001234\n"
    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("bad.csv", csv, "text/csv")},
    )
    body = response.json()
    assert "Missing required columns" in body["data"]["failed"][0]["error"]


def test_student_bulk_invalid_email_fails_row(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    csv = (
        b"student_number,full_name,email\n"
        b"22001234,Jean Pierre,not-valid-email\n"
    )
    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
    )
    body = response.json()
    assert body["data"]["failed"][0]["row"] == 1
    assert "email" in body["data"]["failed"][0]["error"].lower()


def test_student_bulk_invalid_date_of_birth_fails_row(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    csv = (
        b"student_number,full_name,date_of_birth\n"
        b"22001234,Jean Pierre,32-13-2000\n"
    )
    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
    )
    body = response.json()
    assert body["data"]["failed"][0]["row"] == 1
    assert "date_of_birth" in body["data"]["failed"][0]["error"].lower()


def test_student_bulk_enrollment_year_too_far_future_fails_row(client):
    from datetime import date

    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    too_far = date.today().year + 2
    csv = (
        b"student_number,full_name,enrollment_year\n"
        + f"22009999,Jean Pierre,{too_far}\n".encode()
    )
    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
    )
    body = response.json()
    assert body["data"]["failed"][0]["row"] == 1
    assert "enrollment_year" in body["data"]["failed"][0]["error"].lower()


def test_student_bulk_graduation_before_enrollment_fails_row(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = lambda: iter([MagicMock()])

    csv = (
        b"student_number,full_name,enrollment_year,graduation_year\n"
        b"22001234,Jean Pierre,2026,2020\n"
    )
    response = client.post(
        "/api/v1/students/bulk",
        files={"csv_file": ("test.csv", csv, "text/csv")},
    )
    body = response.json()
    assert body["data"]["failed"][0]["row"] == 1
    assert "graduation" in body["data"]["failed"][0]["error"].lower()


def test_student_bulk_valid_csv_creates_students_and_records(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    student = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = None  # no existing student
    db = MagicMock()
    db.query.return_value = q
    db.flush = MagicMock()
    db.commit = MagicMock()

    # Make db.add capture the student so it gets an id
    added = []
    original_add = db.add
    def track_add(obj):
        added.append(obj)
        if hasattr(obj, "student_number"):
            obj.id = uuid4()
    db.add = track_add

    def mock_db():
        yield db

    app.dependency_overrides[student_endpoints.get_db] = mock_db

    csv = (
        b"student_number,full_name,program,department,level,"
        b"enrollment_year,graduation_year,email,phone,date_of_birth,"
        b"course_code,course_name,credits,grade,score,semester,academic_year\n"
        b"22001234,Jean Pierre,BSc CS,School of Computing,Undergraduate,"
        b"2022,2026,jean@example.com,+250700000001,2002-04-12,"
        b"CS301,Database Systems,3,A,85,Semester 1,2025-2026\n"
        b"22001235,Marie Claire,BSc IT,School of Computing,Undergraduate,"
        b"2022,2026,marie@example.com,,,CS301,Database Systems,3,A,90,Semester 1,2025-2026\n"
    )

    with patch("app.api.v1.endpoints.students.write_audit_log"):
        response = client.post(
            "/api/v1/students/bulk",
            files={"csv_file": ("students.csv", csv, "text/csv")},
        )

    body = response.json()
    assert body["success"] is True
    assert body["data"]["failed"] == []
    assert body["data"]["created_students"] == 2
    assert body["data"]["records_added"] == 2


def test_student_bulk_template_returns_csv(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    response = client.get("/api/v1/students/bulk/template")
    assert response.status_code == 200
    assert "text/csv" in response.headers["content-type"]
    assert b"student_number" in response.content
    assert b"full_name" in response.content


def test_bulk_save_academic_records_success(client):
    actor = _make_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    student = _make_student(actor.institution_id)
    student.id = uuid4()

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = student
    q.order_by.return_value = q
    db = MagicMock()
    db.query.return_value = q
    db.begin_nested = MagicMock()
    db.commit = MagicMock()

    records = [
        SimpleNamespace(
            id=uuid4(),
            course_code="CS301",
            course_name="Database Systems",
            credits=3,
            grade="A",
            score=85.0,
            semester="Semester 1",
            academic_year="2025-2026",
            created_at=datetime.now()
        )
    ]
    q.all.return_value = records

    def mock_db():
        yield db

    app.dependency_overrides[student_endpoints.get_db] = mock_db

    payload = [
        {
            "course_code": "CS301",
            "course_name": "Database Systems",
            "credits": 3,
            "grade": "A",
            "score": 85,
            "semester": "Semester 1",
            "academic_year": "2025-2026"
        }
    ]

    with patch("app.api.v1.endpoints.students.write_audit_log"):
        response = client.post(
            f"/api/v1/students/{student.id}/records/bulk",
            json=payload,
        )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert len(body["data"]) == 1
    assert body["data"][0]["course_name"] == "Database Systems"

