"""One document's history for staff (real PostgreSQL)."""
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog, VerificationLog
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    inst = Institution(
        name="History University", code=f"HU{uuid.uuid4().hex[:4].upper()}", official_email="hu@history.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    other = Institution(
        name="Other University", code=f"OU{uuid.uuid4().hex[:4].upper()}", official_email="ou@history.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add_all([inst, other])
    db.flush()
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@history.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    stranger = User(email=f"s-{uuid.uuid4().hex[:6]}@history.test", password_hash="x", role=UserRole.institution_admin,
                    institution_id=other.id, password_changed_at=NOW)
    db.add_all([admin, stranger])
    db.flush()
    public_id = f"HU-{uuid.uuid4().hex[:8]}"
    doc = Document(
        public_document_id=public_id, institution_id=inst.id, holder_name="Bea Student", document_type="DEG",
        department="Science", issue_year=2026, status=DocumentStatus.revoked, qr_code_path="qr.png",
        created_by=admin.id, signature="sig", stamped_pdf_key="stamped/x.pdf", revoke_reason="Issued in error",
        created_at=NOW - timedelta(days=5),
    )
    db.add(doc)
    db.flush()
    at = lambda days: NOW - timedelta(days=days)
    db.add_all([
        AuditLog(actor_user_id=admin.id, actor_role="registrar", action="document.create", target_type="document",
                 target_id=public_id, created_at=at(5), metadata_json=json.dumps({"status": "pending_approval"})),
        AuditLog(actor_user_id=admin.id, actor_role="institution_admin", action="document.approve", target_type="document",
                 target_id=public_id, created_at=at(4)),
        AuditLog(actor_user_id=admin.id, actor_role="institution_admin", action="document.revoke", target_type="document",
                 target_id=public_id, created_at=at(1),
                 metadata_json=json.dumps({"reason": "Issued in error", "holder_email": "private@example.com"})),
        AuditLog(actor_user_id=admin.id, actor_role="institution_admin", action="user.create", target_type="user",
                 target_id=public_id, created_at=at(2)),  # not a document event: must not show
        VerificationLog(public_document_id=public_id, outcome="VERIFIED", requester_ip="1.1.1.1", checked_at=at(3)),
        VerificationLog(public_document_id=public_id, outcome="REVOKED", requester_ip="1.1.1.2", checked_at=at(0.5)),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin
    try:
        yield {"id": public_id, "stranger": stranger}
    finally:
        app.dependency_overrides.clear()


def _history(public_id):
    return TestClient(app, raise_server_exceptions=False).get(f"/api/v1/documents/{public_id}/history")


def test_the_history_lists_what_happened_in_order_with_roles_not_emails(world):
    data = _history(world["id"]).json()["data"]
    assert [event["label"] for event in data["timeline"]] == ["Registered", "Approved, stamped and signed", "Revoked"]
    assert [event["by"] for event in data["timeline"]] == ["Registrar", "Institution administrator", "Institution administrator"]
    assert "private@example.com" not in json.dumps(data)          # personal details in the audit entry never leak
    assert data["timeline"][2]["note"] == "Issued in error"


def test_unrelated_audit_entries_are_left_out(world):
    labels = [event["label"] for event in _history(world["id"]).json()["data"]["timeline"]]
    assert not any("user" in label.lower() for label in labels)


def test_the_details_and_check_counts_are_included(world):
    data = _history(world["id"]).json()["data"]
    assert data["document"]["status"] == "revoked" and data["document"]["is_signed"] is True
    assert data["document"]["holder_name"] == "Bea Student"
    assert data["checks"]["total"] == 2
    assert data["checks"]["by_outcome"] == {"VERIFIED": 1, "REVOKED": 1}
    assert data["checks"]["last_checked_at"] is not None


def test_another_institutions_staff_get_not_found(world):
    app.dependency_overrides[deps.get_current_user] = lambda: world["stranger"]
    assert _history(world["id"]).status_code == 404


def test_an_unknown_or_malformed_id_is_refused(world):
    assert _history("NOPE-123").status_code == 404
    assert _history("bad%20id").status_code in (400, 404)
