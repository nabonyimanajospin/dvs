"""
Tests for Q23: Restricting student linking/unlinking strictly to pending_approval documents.

Enforces that active, revoked, expired, and disputed documents cannot mutate student identity,
and that cross-tenant student IDs are rejected.
"""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4
import pytest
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


def _get_error_message(resp):
    data = resp.json()
    if "detail" in data:
        return data["detail"]
    if "error" in data and isinstance(data["error"], dict):
        return data["error"].get("message", "")
    return str(data)


@pytest.mark.parametrize(
    "status",
    [
        DocumentStatus.active,
        DocumentStatus.revoked,
        DocumentStatus.expired,
        DocumentStatus.disputed,
    ],
)
def test_link_student_fails_on_non_pending_documents(status):
    """Q23: Mutation of student links on active, revoked, expired, or disputed documents must return 400."""
    inst_id = uuid4()
    inst = _make_institution(inst_id)
    user = _make_user(UserRole.institution_admin, inst_id)

    student_id = uuid4()
    student = SimpleNamespace(
        id=student_id,
        institution_id=inst_id,
        student_number="STU-001",
        full_name="Jane Doe",
        program="BSc Computer Science",
    )

    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id=f"DOC-TEST-{status.value.upper()}",
        institution_id=inst_id,
        institution=inst,
        holder_name="Certified Holder",
        document_type="DEG",
        department="Computer Science",
        issue_year="2025",
        grade_class="First Class",
        status=status,
        student_id=None,
        file_object_key=None,
        qr_code_path="qr/doc.png",
        stamped_pdf_key=None,
        created_at=datetime.now(timezone.utc),
    )

    class FakeQuery:
        def __init__(self, target):
            self.target = target

        def filter(self, *args, **kwargs):
            return self

        def filter_by(self, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def first(self):
            return self.target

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

    app.dependency_overrides[get_db] = lambda: FakeDB()
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[require_compliant_institution_user] = lambda: user

    client = TestClient(app)
    try:
        # Attempt to link
        resp = client.patch(
            f"/api/v1/documents/{doc.public_document_id}/student",
            json={"student_id": str(student.id)},
        )
        assert resp.status_code == 400
        msg = _get_error_message(resp)
        assert f"Cannot mutate student links on a {status.value} document" in msg

        # Attempt to unlink
        resp_unlink = client.patch(
            f"/api/v1/documents/{doc.public_document_id}/student",
            json={"student_id": None},
        )
        assert resp_unlink.status_code == 400
        msg_unlink = _get_error_message(resp_unlink)
        assert f"Cannot mutate student links on a {status.value} document" in msg_unlink
    finally:
        app.dependency_overrides.clear()


def test_link_student_succeeds_on_pending_approval_document():
    """Q23: Linking and unlinking is permitted when document is in pending_approval state."""
    inst_id = uuid4()
    inst = _make_institution(inst_id)
    user = _make_user(UserRole.institution_admin, inst_id)

    student_id = uuid4()
    student = SimpleNamespace(
        id=student_id,
        institution_id=inst_id,
        student_number="STU-PENDING-001",
        full_name="Pending Student",
        program="BSc Information Technology",
    )

    doc = SimpleNamespace(
        id=uuid4(),
        public_document_id="DOC-PENDING-001",
        institution_id=inst_id,
        institution=inst,
        holder_name="Draft Holder",
        document_type="DEG",
        department="IT",
        issue_year="2025",
        grade_class="Upper Second",
        status=DocumentStatus.pending_approval,
        student_id=None,
        file_object_key=None,
        qr_code_path="qr/doc.png",
        stamped_pdf_key=None,
        created_at=datetime.now(timezone.utc),
    )

    class FakeQuery:
        def __init__(self, target):
            self.target = target

        def filter(self, *args, **kwargs):
            return self

        def filter_by(self, **kwargs):
            return self

        def order_by(self, *args, **kwargs):
            return self

        def first(self):
            return self.target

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

    app.dependency_overrides[get_db] = lambda: FakeDB()
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[require_compliant_institution_user] = lambda: user

    client = TestClient(app)
    try:
        with patch("app.services.audit.write_audit_log"):
            resp = client.patch(
                f"/api/v1/documents/{doc.public_document_id}/student",
                json={"student_id": str(student.id)},
            )
            assert resp.status_code == 200
            assert doc.student_id == student.id
            assert doc.holder_name == student.full_name

            # Unlink
            resp_unlink = client.patch(
                f"/api/v1/documents/{doc.public_document_id}/student",
                json={"student_id": None},
            )
            assert resp_unlink.status_code == 200
            assert doc.student_id is None
    finally:
        app.dependency_overrides.clear()


def test_link_student_cross_tenant_rejected():
    """Q23: Attempting to link a student from a different institution must return 404."""
    inst_a_id = uuid4()
    inst_b_id = uuid4()
    inst_a = _make_institution(inst_a_id)
    user_a = _make_user(UserRole.institution_admin, inst_a_id)

    # Student belongs to inst_b
    student_b = SimpleNamespace(
        id=uuid4(),
        institution_id=inst_b_id,
        student_number="STU-TENANT-B",
        full_name="Alien Student",
        program="Economics",
    )

    doc_a = SimpleNamespace(
        id=uuid4(),
        public_document_id="DOC-TENANT-A-001",
        institution_id=inst_a_id,
        institution=inst_a,
        holder_name="Local Holder",
        document_type="DEG",
        department="Economics",
        issue_year="2025",
        grade_class="Distinction",
        status=DocumentStatus.pending_approval,
        student_id=None,
        file_object_key=None,
        qr_code_path="qr/doc.png",
        stamped_pdf_key=None,
        created_at=datetime.now(timezone.utc),
    )

    class FakeQuery:
        def __init__(self, target):
            self.target = target

        def filter(self, *args, **kwargs):
            return self

        def filter_by(self, **kwargs):
            # If query filters by institution_id, only return if matches
            if "institution_id" in kwargs and kwargs["institution_id"] != getattr(self.target, "institution_id", None):
                return FakeQuery(None)
            return FakeQuery(self.target)

        def order_by(self, *args, **kwargs):
            return self

        def first(self):
            return self.target

    class FakeDB:
        def query(self, model, *args, **kwargs):
            model_name = getattr(model, "__name__", str(model))
            if "Student" in model_name:
                return FakeQuery(student_b)
            if "Document" in model_name:
                return FakeQuery(doc_a)
            if "Institution" in model_name:
                return FakeQuery(inst_a)
            return FakeQuery(None)

        def add(self, obj):
            pass

        def commit(self):
            pass

        def refresh(self, obj):
            pass

    app.dependency_overrides[get_db] = lambda: FakeDB()
    app.dependency_overrides[get_current_user] = lambda: user_a
    app.dependency_overrides[require_compliant_institution_user] = lambda: user_a

    client = TestClient(app)
    try:
        resp = client.patch(
            f"/api/v1/documents/{doc_a.public_document_id}/student",
            json={"student_id": str(student_b.id)},
        )
        assert resp.status_code == 404
        msg = _get_error_message(resp)
        assert "Student not found in your institution" in msg
    finally:
        app.dependency_overrides.clear()
