"""List screens must make the same number of database queries for 30 rows as for 3 (no N+1), checked on real PostgreSQL."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from app.api import deps
from app.api.v1.endpoints import student_portal
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.student import Student
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _add_documents(db, institution, admin, how_many):
    tag = uuid.uuid4().hex[:6]
    for i in range(how_many):
        student = Student(institution_id=institution.id, student_number=f"{tag}-{i}", full_name=f"Holder {i}", email=f"holder-{tag}-{i}@test.example", created_by=admin.id)
        db.add(student)
        db.flush()
        doc = Document(public_document_id=f"QB-{tag}-{i}", institution_id=institution.id, holder_name=student.full_name, holder_email=student.email,
                       document_type="DEG", department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="q.png", created_by=admin.id,
                       student_id=student.id, signature="s", stamped_pdf_key="k.pdf")
        db.add(doc)
        db.add(VerificationLog(public_document_id=doc.public_document_id, outcome="VERIFIED", institution_id=institution.id, checked_at=NOW))
    db.flush()


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    inst = Institution(name=f"Budget College {tag}", code=f"BQ{tag[:4].upper()}", official_email=f"bq-{tag}@test.example", status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    admin = User(email=f"admin-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id, password_changed_at=NOW)
    root = User(email=f"root-{tag}@test.example", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    db.add_all([admin, root])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"inst": inst, "admin": admin, "root": root, "state": state}
    finally:
        app.dependency_overrides.clear()


def _queries(db, call):
    """How many SQL statements one request makes."""
    count = {"n": 0}

    def tick(*_args, **_kwargs):
        count["n"] += 1

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", tick)
    try:
        response = call()
    finally:
        event.remove(engine, "before_cursor_execute", tick)
    assert response.status_code == 200, response.text[:300]
    return count["n"]


def _client():
    return TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize("name,path,as_super", [
    ("the institution's documents", "/api/v1/documents?limit=50", False),
    ("the institution's verification history", "/api/v1/documents/verifications?limit=50", False),
    ("the platform's documents", "/api/v1/admin/documents?limit=50", True),
])
def test_a_list_does_not_make_more_queries_for_more_rows(world, db, name, path, as_super):
    if as_super:
        world["state"]["user"] = world["root"]
    _add_documents(db, world["inst"], world["admin"], 3)
    small = _queries(db, lambda: _client().get(path))
    _add_documents(db, world["inst"], world["admin"], 27)
    large = _queries(db, lambda: _client().get(path))
    assert large <= small + 1, f"{name}: {small} queries for 3 documents but {large} for 30 (an N+1 problem)"


def test_the_holders_own_list_does_not_make_more_queries_for_more_documents(world, db):
    email = f"holder-me-{uuid.uuid4().hex[:6]}@test.example"
    app.dependency_overrides[student_portal.get_current_student_email] = lambda: email

    def add(n):
        for i in range(n):
            db.add(Document(public_document_id=f"HM-{uuid.uuid4().hex[:8]}", institution_id=world["inst"].id, holder_name="Me", holder_email=email, document_type="DEG",
                            department="Science", issue_year=2026 - (i % 5), status=DocumentStatus.active, qr_code_path="q.png", created_by=world["admin"].id, signature="s"))
        db.flush()

    add(3)
    small = _queries(db, lambda: _client().get("/api/v1/student-portal/documents"))
    add(27)
    large = _queries(db, lambda: _client().get("/api/v1/student-portal/documents"))
    assert large <= small + 1, f"{small} queries for 3 documents but {large} for 30 (an N+1 problem)"
