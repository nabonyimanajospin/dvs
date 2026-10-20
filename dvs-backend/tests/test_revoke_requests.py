"""Revoking a live credential needs a second person: a registrar asks, an institution admin decides.

These run against the real test database. The credential is left exactly as it was while a request is open, so the
public sees no change until an admin approves.
"""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services.document_service import revoke_document_record

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _user(inst: Institution, role: UserRole, tag: str) -> User:
    return User(
        email=f"{tag}-{uuid.uuid4().hex[:6]}@revoke.test",
        password_hash="x",
        role=role,
        institution_id=inst.id,
        password_changed_at=NOW,
    )


@pytest.fixture
def world(db):
    inst = Institution(
        name="Revoke University",
        code=f"RV{uuid.uuid4().hex[:4].upper()}",
        official_email="office@revoke.test",
        status=InstitutionStatus.approved,
        terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    admin = _user(inst, UserRole.institution_admin, "admin")
    registrar = _user(inst, UserRole.registrar, "registrar")
    auditor = _user(inst, UserRole.auditor, "auditor")
    db.add_all([admin, registrar, auditor])
    db.flush()
    document = Document(
        public_document_id=f"RV-DOC-{uuid.uuid4().hex[:8]}",
        institution_id=inst.id,
        holder_name="Chantal Uwase",
        document_type="DEG",
        department="Science",
        issue_year=2026,
        status=DocumentStatus.active,
        qr_code_path="qr",
        created_by=admin.id,
    )
    db.add(document)
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield {"inst": inst, "admin": admin, "registrar": registrar, "auditor": auditor, "doc": document}
    finally:
        app.dependency_overrides.clear()


def _as(user: User) -> TestClient:
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app)


def _audit_actions(db, document_id: str) -> list[str]:
    rows = db.query(AuditLog).filter(AuditLog.target_id == document_id).order_by(AuditLog.created_at).all()
    return [row.action for row in rows]


def test_a_registrars_revoke_becomes_a_request_and_the_credential_stays_valid(db, world):
    doc = world["doc"]
    response = _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})
    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "revoke_requested"

    db.refresh(doc)
    assert doc.status == DocumentStatus.active and doc.revoked_at is None
    assert doc.revoke_requested_by == world["registrar"].id
    assert doc.revoke_request_reason == "Issued in error"
    assert "document.revoke_requested" in _audit_actions(db, doc.public_document_id)


def test_the_admin_is_emailed_when_a_request_is_made(db, world):
    doc = world["doc"]
    _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})
    mail = db.query(EmailOutbox).filter(EmailOutbox.recipient == "office@revoke.test").all()
    assert any(doc.public_document_id in row.subject for row in mail)


def test_a_request_needs_a_reason_and_cannot_be_made_twice(db, world):
    doc = world["doc"]
    client = _as(world["registrar"])
    url = f"/api/v1/documents/{doc.public_document_id}/revoke"
    assert client.post(url, data={"reason": "   "}).status_code == 400
    assert client.post(url, data={"reason": "Issued in error"}).status_code == 200
    assert client.post(url, data={"reason": "Again"}).status_code == 409


def test_an_admin_revokes_directly_and_that_answers_any_open_request(db, world):
    doc = world["doc"]
    url = f"/api/v1/documents/{doc.public_document_id}/revoke"
    _as(world["registrar"]).post(url, data={"reason": "Issued in error"})
    response = _as(world["admin"]).post(url, data={"reason": "Confirmed fraud"})
    assert response.status_code == 200 and response.json()["data"]["status"] == "revoked"
    db.refresh(doc)
    assert doc.status == DocumentStatus.revoked and doc.revoke_reason == "Confirmed fraud"
    assert doc.revoke_requested_at is None and doc.revoke_request_reason is None


def test_the_service_refuses_a_registrar_even_if_a_route_forgot_to_check(db, world):
    with pytest.raises(HTTPException) as refused:
        revoke_document_record(db, world["registrar"], world["doc"].public_document_id, "Issued in error")
    assert refused.value.status_code == 403
    db.refresh(world["doc"])
    assert world["doc"].status == DocumentStatus.active


def test_only_an_admin_sees_the_queue(db, world):
    doc = world["doc"]
    _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})

    queue = _as(world["admin"]).get("/api/v1/documents/revoke-requests")
    assert queue.status_code == 200
    items = queue.json()["data"]["items"]
    assert [item["public_document_id"] for item in items] == [doc.public_document_id]
    assert items[0]["reason"] == "Issued in error"
    assert items[0]["requested_by_email"] == world["registrar"].email

    assert _as(world["registrar"]).get("/api/v1/documents/revoke-requests").status_code == 403
    assert _as(world["auditor"]).get("/api/v1/documents/revoke-requests").status_code == 403


def test_approving_revokes_the_credential_and_tells_the_registrar(db, world):
    doc = world["doc"]
    _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})
    response = _as(world["admin"]).post(
        f"/api/v1/documents/{doc.public_document_id}/revoke-decision", json={"decision": "approve", "note": "Checked"},
    )
    assert response.status_code == 200, response.text
    db.refresh(doc)
    assert doc.status == DocumentStatus.revoked and doc.revoke_reason == "Issued in error"
    assert doc.revoke_requested_at is None
    actions = _audit_actions(db, doc.public_document_id)
    assert "document.revoke_request_approved" in actions and "document.revoke" in actions
    mail = db.query(EmailOutbox).filter(EmailOutbox.recipient == world["registrar"].email).all()
    assert any("approved" in row.subject for row in mail)


def test_declining_keeps_the_credential_valid_and_clears_the_request(db, world):
    doc = world["doc"]
    url = f"/api/v1/documents/{doc.public_document_id}"
    _as(world["registrar"]).post(f"{url}/revoke", data={"reason": "Issued in error"})
    response = _as(world["admin"]).post(f"{url}/revoke-decision", json={"decision": "decline", "note": "It is correct"})
    assert response.status_code == 200 and response.json()["data"]["status"] == "active"
    db.refresh(doc)
    assert doc.status == DocumentStatus.active and doc.revoke_requested_at is None
    assert "document.revoke_request_declined" in _audit_actions(db, doc.public_document_id)
    # The registrar may ask again later.
    assert _as(world["registrar"]).post(f"{url}/revoke", data={"reason": "New evidence"}).status_code == 200


def test_a_decision_needs_an_admin_a_request_and_a_valid_choice(db, world):
    doc = world["doc"]
    url = f"/api/v1/documents/{doc.public_document_id}/revoke-decision"
    assert _as(world["admin"]).post(url, json={"decision": "approve"}).status_code == 400  # nothing to decide
    _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})
    assert _as(world["registrar"]).post(url, json={"decision": "approve"}).status_code == 403
    assert _as(world["auditor"]).post(url, json={"decision": "approve"}).status_code == 403
    assert _as(world["admin"]).post(url, json={"decision": "maybe"}).status_code == 422
    db.refresh(doc)
    assert doc.status == DocumentStatus.active


def test_the_documents_list_marks_documents_with_an_open_request(db, world):
    doc = world["doc"]
    _as(world["registrar"]).post(f"/api/v1/documents/{doc.public_document_id}/revoke", data={"reason": "Issued in error"})
    items = _as(world["admin"]).get("/api/v1/documents").json()["data"]["items"]
    assert [item["revoke_requested"] for item in items if item["public_document_id"] == doc.public_document_id] == [True]


def test_auditors_cannot_read_who_has_checked_documents(db, world):
    client = _as(world["auditor"])
    assert client.get("/api/v1/documents/verifications").status_code == 403
    assert client.get("/api/v1/documents/verifications/export").status_code == 403
    # Audit logs and reports stay open to them.
    assert client.get("/api/v1/documents/audit-logs").status_code == 200
    assert client.get("/api/v1/documents/reports/summary").status_code == 200
