from datetime import datetime, timedelta, timezone
from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from jose import jwt

from app.main import app
from app.core.config import settings
from app.core.database import get_db
from app.core.security import ALGORITHM
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _make_student_token(email: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": f"student:{email}",
        "type": "access",
        "iat": now.timestamp(),
        "exp": (now + timedelta(hours=1)).timestamp(),
        "jti": str(uuid4()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def test_old_jwt_cannot_access_unlinked_or_reassigned_document(client: TestClient, db):
    # 1. Create institution
    inst = Institution(
        code="AUCA",
        name="AUCA University",
        official_email="info@auca.ac.rw",
        status=InstitutionStatus.approved,
    )
    db.add(inst)
    db.commit()
    db.refresh(inst)

    creator = User(
        email="creator@auca.ac.rw",
        password_hash="fakehash",
        role=UserRole.registrar,
        institution_id=inst.id,
        is_active=True,
    )
    db.add(creator)
    db.commit()
    db.refresh(creator)

    # 2. Create student with original email
    student = Student(
        institution_id=inst.id,
        student_number="AUCA-2022-001",
        full_name="Alice Uwase",
        email="alice.old@auca.ac.rw",
        created_by=creator.id,
    )
    db.add(student)
    db.commit()
    db.refresh(student)

    # 3. Create active document linked to student
    doc = Document(
        institution_id=inst.id,
        public_document_id="AUCA-DEG-2026-ALICE01",
        holder_name="Alice Uwase",
        holder_email="alice.old@auca.ac.rw",
        student_id=student.id,
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        status=DocumentStatus.active,
        file_object_key="docs/alice.pdf",
        file_sha256="abc12345",
        qr_code_path="qr/alice.png",
        created_by=creator.id,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    # 4. Holder obtains token for alice.old@auca.ac.rw
    old_token = _make_student_token("alice.old@auca.ac.rw")

    # Accessing documents with old token returns the document
    resp1 = client.get(
        "/api/v1/student-portal/documents",
        headers={"Authorization": f"Bearer {old_token}"},
    )
    assert resp1.status_code == 200
    docs1 = resp1.json()["data"]["documents"]
    assert len(docs1) == 1
    assert docs1[0]["public_document_id"] == "AUCA-DEG-2026-ALICE01"

    # 5. Admin updates student email and unlinks old email from the document
    student.email = "alice.new@auca.ac.rw"
    doc.holder_email = "alice.new@auca.ac.rw"
    db.commit()

    # 6. Holder with OLD token now queries documents:
    # Because get_current_student_email evaluates sub claim strictly ('alice.old@auca.ac.rw'),
    # the unlinked document is NO LONGER returned!
    resp2 = client.get(
        "/api/v1/student-portal/documents",
        headers={"Authorization": f"Bearer {old_token}"},
    )
    assert resp2.status_code == 200
    docs2 = resp2.json()["data"]["documents"]
    assert len(docs2) == 0, "Old JWT must not have access to document after email reassignment"

    # 7. A new token issued for alice.new@auca.ac.rw CAN see the document
    new_token = _make_student_token("alice.new@auca.ac.rw")
    resp3 = client.get(
        "/api/v1/student-portal/documents",
        headers={"Authorization": f"Bearer {new_token}"},
    )
    assert resp3.status_code == 200
    docs3 = resp3.json()["data"]["documents"]
    assert len(docs3) == 1
    assert docs3[0]["public_document_id"] == "AUCA-DEG-2026-ALICE01"
