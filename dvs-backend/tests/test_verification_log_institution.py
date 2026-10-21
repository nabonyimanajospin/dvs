"""Every check records which institution it was about, so an institution's history is a fast index scan (real PostgreSQL)."""
import hashlib
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.core.database import get_db
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.user import User
from app.services.verification_service import verify_document_and_log

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _world(db):
    tag = uuid.uuid4().hex[:6]
    inst = Institution(name=f"Log College {tag}", code=f"LG{tag[:4].upper()}", official_email=f"office-{tag}@example.org",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    issuer = User(email=f"issuer-{tag}@example.org", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id,
                  password_changed_at=NOW)
    db.add(issuer)
    db.flush()
    return inst, issuer, tag


def _document(db, inst, issuer, public_id, status=DocumentStatus.active, file_sha256=None):
    doc = Document(public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type="DEG", department="Science",
                   issue_year=2026, status=status, qr_code_path="qr.png", created_by=issuer.id, file_sha256=file_sha256)
    db.add(doc)
    db.flush()
    return doc


def _logs(db, public_id):
    return db.query(VerificationLog).filter(VerificationLog.public_document_id == public_id).all()


def test_a_check_of_a_real_document_records_its_institution(db):
    inst, issuer, tag = _world(db)
    public_id = f"LG-{tag}-1"
    _document(db, inst, issuer, public_id)
    verify_document_and_log(db=db, public_document_id=public_id, requester_ip="1.2.3.4", user_agent="test")
    (log,) = _logs(db, public_id)
    assert log.institution_id == inst.id


def test_a_check_of_a_document_not_yet_released_records_its_institution_too(db):
    inst, issuer, tag = _world(db)
    public_id = f"LG-{tag}-2"
    _document(db, inst, issuer, public_id, status=DocumentStatus.pending_approval)
    result = verify_document_and_log(db=db, public_document_id=public_id, requester_ip="1.2.3.4", user_agent="test")
    assert result["status"] == "NOT_FOUND"  # the public still sees "not found"
    (log,) = _logs(db, public_id)
    assert log.institution_id == inst.id


def test_a_check_of_an_id_that_never_existed_belongs_to_no_institution(db):
    public_id = f"NOPE-{uuid.uuid4().hex[:8]}"
    verify_document_and_log(db=db, public_document_id=public_id, requester_ip="1.2.3.4", user_agent="test")
    (log,) = _logs(db, public_id)
    assert log.institution_id is None


def test_a_tampered_file_check_records_the_institution(db, client):
    inst, issuer, tag = _world(db)
    public_id = f"LG-{tag}-3"
    content = b"%PDF-1.4 the original upload, not the stamped copy " + tag.encode()
    _document(db, inst, issuer, public_id, file_sha256=hashlib.sha256(content).hexdigest())
    response = client.post("/api/v1/verification/verify-file", files={"file": ("original.pdf", content, "application/pdf")})
    assert response.status_code == 200
    assert response.json()["data"]["status"] == "TAMPERED"
    (log,) = _logs(db, public_id)
    assert log.outcome == "TAMPERED" and log.institution_id == inst.id
