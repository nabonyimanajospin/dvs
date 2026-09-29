"""
Tests for document student linking and administrative global document listing.
"""

from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from app.api.deps import get_current_user, get_db, require_compliant_institution_user
from app.models.enums import DocumentStatus, UserRole, InstitutionStatus


def _make_institution(inst_id=None):
    return SimpleNamespace(
        id=inst_id or uuid4(),
        code="AUCA",
        status=InstitutionStatus.approved,
        name="Test Institution",
        official_email="admin@test.ac.rw",
    )


def _make_user(role=UserRole.institution_admin, inst_id=None):
    return SimpleNamespace(
        id=uuid4(),
        email="admin@test.ac.rw",
        role=role,
        institution_id=inst_id or uuid4(),
        is_active=True,
    )


def test_link_and_unlink_document_to_student():
    inst_id = uuid4()
    inst = _make_institution(inst_id)
    user = _make_user(UserRole.institution_admin, inst_id)

    student_id = uuid4()
    student = SimpleNamespace(
        id=student_id,
        institution_id=inst_id,
        student_number="STU-LINK-001",
        full_name="Jane Doe Link",
        program="BSc Computer Science",
    )

    now = datetime.now(timezone.utc)
    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="DOC-UNLINKED-999",
        institution_id=inst_id,
        institution=inst,
        holder_name="Unlinked Holder",
        document_type="DEG",
        department="Computer Science",
        issue_year="2025",
        grade_class="First Class",
        status=DocumentStatus.pending_approval,
        student_id=None,
        file_object_key=None,
        qr_code_path="qr/DOC-UNLINKED-999.png",
        stamped_pdf_key=None,
        created_at=now,
    )

    class FakeQuery:
        def __init__(self, target):
            self.target = target

        def filter(self, *args, **kwargs):
            return self

        def filter_by(self, **kwargs):
            return self

        def join(self, *args, **kwargs):
            return self

        def outerjoin(self, *args, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def offset(self, *args, **kwargs):
            return self

        def limit(self, *args, **kwargs):
            return self

        def first(self):
            return self.target

        def count(self):
            return 1 if self.target else 0

        def all(self):
            if isinstance(self.target, tuple):
                return [self.target]
            return [self.target] if self.target else []

    class FakeDB:
        def query(self, model, *args, **kwargs):
            model_name = getattr(model, "__name__", str(model))
            if "Student" in model_name:
                return FakeQuery(student)
            if "Document" in model_name:
                return FakeQuery(doc)
            if "Institution" in model_name:
                return FakeQuery(inst)
            return FakeQuery(None)

        def add(self, obj):
            pass

        def commit(self):
            pass

        def refresh(self, obj):
            pass

    mock_db = FakeDB()
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[require_compliant_institution_user] = lambda: user

    client = TestClient(app)
    try:
        # Link document to student
        resp = client.patch(
            f"/api/v1/documents/{doc.public_document_id}/student",
            json={"student_id": str(student.id)},
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["public_document_id"] == doc.public_document_id

        # Unlink document
        resp_unlink = client.patch(
            f"/api/v1/documents/{doc.public_document_id}/student",
            json={"student_id": None},
        )
        assert resp_unlink.status_code == 200
        data_unlink = resp_unlink.json()["data"]
        assert data_unlink["student_id"] is None
    finally:
        app.dependency_overrides.clear()


def test_admin_list_all_documents():
    inst_id = uuid4()
    inst = _make_institution(inst_id)
    super_admin = _make_user(UserRole.super_admin, None)

    now = datetime.now(timezone.utc)
    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="DOC-GLOBAL-ADMIN-001",
        institution_id=inst_id,
        institution=inst,
        holder_name="Global Test Holder",
        document_type="TRN",
        department="IT",
        issue_year="2026",
        grade_class="Distinction",
        status=DocumentStatus.active, revoke_reason=None,
        student_id=None,
        file_object_key=None,
        created_at=now,
    )

    class FakeQuery:
        def filter(self, *args, **kwargs):
            return self

        def join(self, *args, **kwargs):
            return self

        def outerjoin(self, *args, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def offset(self, *args, **kwargs):
            return self

        def limit(self, *args, **kwargs):
            return self

        def count(self):
            return 1

        def all(self):
            return [(doc, inst)]

        def first(self):
            return (doc, inst)

    class FakeDB:
        def query(self, model, *args, **kwargs):
            return FakeQuery()

        def add(self, obj):
            pass

        def commit(self):
            pass

    mock_db = FakeDB()
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_current_user] = lambda: super_admin

    client = TestClient(app)
    try:
        resp = client.get("/api/v1/admin/documents?limit=10")
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert "items" in data
        assert data["total"] >= 1
    finally:
        app.dependency_overrides.clear()
