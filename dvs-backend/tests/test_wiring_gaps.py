"""
Tests for gaps identified in the review:
  - GET /students — pagination params (limit, offset, total)
  - PUT /students/{id} — success, duplicate number conflict
  - GET /verification/public/institutions — returns approved institutions
  - GET /admin/disputes — pagination (limit, offset, total)
"""
import pytest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import students as student_endpoints
from app.api.v1.endpoints import verification as verification_endpoints
from app.api.v1.endpoints import admin as admin_endpoints
from app.models.enums import UserRole, InstitutionStatus


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _make_actor(role=UserRole.institution_admin):
    inst = SimpleNamespace(
        id=uuid4(), code="AUCA",
        status=InstitutionStatus.approved,
        name="Test University",
        official_email="admin@test.ac.rw",
        has_students=True,
        has_courses=True,
        has_grades=True,
        terms_agreed_at=datetime.now(timezone.utc),
    )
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
        created_at=datetime(2026, 1, 1),
        academic_records=[],
    )


def _db_gen(db):
    def _gen():
        yield db
    return _gen


# GET /students pagination

def test_list_students_returns_paginated_envelope(client):
    actor = _make_actor()
    student = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.order_by.return_value = q
    q.offset.return_value = q
    q.limit.return_value = q
    q.count.return_value = 1
    q.all.return_value = [student]
    db = MagicMock()
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = _db_gen(db)

    with patch(
        "app.api.v1.endpoints.students.StudentListItem.model_validate",
        return_value={
            "id": str(student.id),
            "student_number": student.student_number,
            "full_name": student.full_name,
            "program": student.program,
            "department": student.department,
            "level": student.level,
            "enrollment_year": student.enrollment_year,
            "graduation_year": student.graduation_year,
            "created_at": student.created_at.isoformat(),
        },
    ):
        response = client.get("/api/v1/students?limit=10&offset=0")

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert "total" in body["data"]
    assert "items" in body["data"]
    assert body["data"]["total"] == 1
    assert body["data"]["limit"] == 10
    assert body["data"]["offset"] == 0


def test_list_students_limit_capped_at_200(client):
    actor = _make_actor()

    q = MagicMock()
    q.filter.return_value = q
    q.order_by.return_value = q
    q.offset.return_value = q
    q.limit.return_value = q
    q.count.return_value = 0
    q.all.return_value = []
    db = MagicMock()
    db.query.return_value = q

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = _db_gen(db)

    response = client.get("/api/v1/students?limit=9999")
    assert response.status_code == 200
    body = response.json()
    assert body["data"]["limit"] == 200


# PUT /students/{id}

def test_update_student_success(client):
    actor = _make_actor()
    student = _make_student(actor.institution_id)

    q = MagicMock()
    q.filter.return_value = q
    q.first.side_effect = [student, None]
    db = MagicMock()
    db.query.return_value = q
    db.refresh = lambda s: None

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = _db_gen(db)

    with (
        patch("app.api.v1.endpoints.students.write_audit_log"),
        patch(
            "app.api.v1.endpoints.students.StudentOut.model_validate",
            return_value=student,
        ),
    ):
        response = client.put(
            f"/api/v1/students/{student.id}",
            json={
                "student_number": "22001234",
                "full_name": "Jean Pierre Habimana Updated",
                "program": "BSc Computer Science",
                "department": "School of Computing",
                "level": "Undergraduate",
                "enrollment_year": 2022,
                "graduation_year": 2026,
                "email": "jean@example.com",
            },
        )

    assert response.status_code == 200
    assert response.json()["success"] is True


def test_update_student_duplicate_number_returns_409(client):
    actor = _make_actor()
    student = _make_student(actor.institution_id)

    other_student = _make_student(actor.institution_id)
    other_student.student_number = "99999999"

    call_count = {"n": 0}

    def side_effect(*a, **kw):
        call_count["n"] += 1
        q = MagicMock()
        q.filter.return_value = q
        if call_count["n"] == 1:
            q.first.return_value = student
        else:
            q.first.return_value = other_student
        return q

    db = MagicMock()
    db.query.side_effect = side_effect

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = _db_gen(db)

    response = client.put(
        f"/api/v1/students/{student.id}",
        json={
            "student_number": "99999999",
            "full_name": "Jean Pierre",
        },
    )
    assert response.status_code == 409


# GET /verification/public/institutions

def test_public_institutions_returns_approved_list(client):
    inst = SimpleNamespace(
        id=uuid4(),
        name="AUCA",
        code="AUCA",
        website="https://auca.ac.rw",
        logo_url=None,
        holder_label="Student",
        status=InstitutionStatus.approved,
    )

    q = MagicMock()
    q.filter.return_value = q
    q.order_by.return_value = q
    q.all.return_value = [inst]
    db = MagicMock()
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    response = client.get("/api/v1/verification/public/institutions")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert isinstance(body["data"], list)
    assert body["data"][0]["code"] == "AUCA"
    assert body["data"][0]["name"] == "AUCA"


# GET /admin/disputes pagination

def test_admin_disputes_pagination(client):
    from app.models.enums import DocumentStatus

    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user

    doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-DISPUTED01",
        holder_name="Jean Pierre",
        document_type="DEG",
        institution_id=uuid4(),
        revoke_reason="Disputed",
        created_at=datetime(2026, 1, 1),
        last_modified_at=datetime(2026, 2, 1),
        status=DocumentStatus.disputed,
    )

    count_q = MagicMock()
    count_q.filter.return_value = count_q
    count_q.count.return_value = 1

    rows_q = MagicMock()
    rows_q.outerjoin.return_value = rows_q
    rows_q.filter.return_value = rows_q
    rows_q.order_by.return_value = rows_q
    rows_q.offset.return_value = rows_q
    rows_q.limit.return_value = rows_q
    rows_q.all.return_value = [(doc, "Test University")]

    call_count = {"n": 0}

    def side_effect(*args):
        call_count["n"] += 1
        if call_count["n"] == 1:
            return rows_q
        return count_q

    db = MagicMock()
    db.query.side_effect = side_effect

    app.dependency_overrides[admin_endpoints.get_db] = _db_gen(db)

    response = client.get("/api/v1/admin/disputes?limit=10&offset=0")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert "total" in body["data"]
    assert "items" in body["data"]
    assert body["data"]["limit"] == 10
    assert body["data"]["offset"] == 0


def test_dynamic_qr_caching(client):
    from app.models.enums import DocumentStatus
    from app.api.v1.endpoints.verification import _qr_cache
    _qr_cache.clear()

    doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-CACHEDQR",
        status=DocumentStatus.active,
    )

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    with patch("app.services.qr.generate_qr_bytes", return_value=b"fake-qr-bytes") as mock_gen:
        r1 = client.get("/api/v1/verification/AUCA-DEG-2026-CACHEDQR/qr")
        assert r1.status_code == 200
        assert r1.content == b"fake-qr-bytes"
        mock_gen.assert_called_once()

        r2 = client.get("/api/v1/verification/AUCA-DEG-2026-CACHEDQR/qr")
        assert r2.status_code == 200
        assert r2.content == b"fake-qr-bytes"
        assert mock_gen.call_count == 1


def test_verify_file_by_stamped_hash(client):
    import hashlib
    contents = b"%PDF-test-stamped-pdf-data"
    computed_hash = hashlib.sha256(contents).hexdigest()

    doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-STAMPEDMATCH",
        file_sha256="some-other-hash",
        stamped_file_sha256=computed_hash,
    )

    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = doc
    db = MagicMock()
    db.query.return_value = q

    app.dependency_overrides[verification_endpoints.get_db] = _db_gen(db)

    mock_result = {
        "status": "VERIFIED",
        "public_document_id": doc.public_document_id,
    }

    with patch("app.api.v1.endpoints.verification.verify_document_and_log", return_value=mock_result):
        response = client.post(
            "/api/v1/verification/verify-file",
            files={"file": ("certificate_stamped.pdf", contents, "application/pdf")},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["data"]["status"] == "VERIFIED"
    assert body["data"]["public_document_id"] == doc.public_document_id
