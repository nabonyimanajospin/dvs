"""Document lifecycle gaps from the endpoint audit (slice S2): reject/withdraw, and who decides a dispute."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services.billing_service import seed_subscription_plans
from app.services.document_service import create_document_record

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    seed_subscription_plans(db)
    inst = Institution(
        name="Flow University", code=f"FL{uuid.uuid4().hex[:4].upper()}", official_email="office@flow.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW, billing_status="active_paid", paid_status="paid",
    )
    other = Institution(
        name="Other University", code=f"OT{uuid.uuid4().hex[:4].upper()}", official_email="office@other.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add_all([inst, other])
    db.flush()

    def make(role, institution, tag):
        user = User(
            email=f"{tag}-{uuid.uuid4().hex[:6]}@flow.test", password_hash="x", role=role,
            institution_id=institution.id, password_changed_at=NOW,
        )
        db.add(user)
        db.flush()
        user.institution = institution
        return user

    admin = make(UserRole.institution_admin, inst, "admin")
    maker = make(UserRole.registrar, inst, "maker")
    colleague = make(UserRole.registrar, inst, "colleague")
    outsider = make(UserRole.institution_admin, other, "outsider")
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield {"db": db, "inst": inst, "admin": admin, "maker": maker, "colleague": colleague, "outsider": outsider}
    finally:
        app.dependency_overrides.clear()


def _as(user) -> TestClient:
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app)


def _pending(w, **extra):
    """A record submitted by the registrar and waiting for approval (record-only, so it needs no PDF)."""
    return create_document_record(
        db=w["db"], actor=w["maker"], holder_name=extra.pop("holder_name", "Aline Mukamana"), document_type="CRT",
        department="Technology", issue_year=2026, grade_class=None, source_file=None, commit=False,
        holder_email=extra.pop("holder_email", f"holder-{uuid.uuid4().hex[:6]}@example.com"), **extra,
    )


def _audit_actions(db, target_id):
    return [row.action for row in db.query(AuditLog).filter(AuditLog.target_id == target_id).order_by(AuditLog.id)]


# -- Reject and withdraw ---------------------------------------------------------------------------------------

def test_an_admin_can_reject_a_pending_document_with_a_reason(world):
    doc = _pending(world)
    response = _as(world["admin"]).post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "Wrong spelling of the name"})
    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "rejected"

    world["db"].refresh(doc)
    assert doc.deleted_at is not None and doc.modification_reason == "Wrong spelling of the name"
    assert "document.rejected" in _audit_actions(world["db"], doc.public_document_id)
    assert [row for row in world["db"].new if isinstance(row, AuditLog)] == []

    # It is gone from the lists, from the pending count, and from public verification.
    listing = _as(world["admin"]).get("/api/v1/documents").json()["data"]["items"]
    assert doc.public_document_id not in [item["public_document_id"] for item in listing]
    from app.services.verification_service import verify_document_and_log

    assert verify_document_and_log(world["db"], doc.public_document_id, "203.0.113.5", "test")["status"] == "NOT_FOUND"


def test_the_registrar_is_told_why_it_was_rejected(world):
    doc = _pending(world)
    _as(world["admin"]).post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "Wrong spelling of the name"})
    mail = world["db"].query(EmailOutbox).filter(EmailOutbox.recipient == world["maker"].email).all()
    assert any("Wrong spelling of the name" in row.body for row in mail)


def test_a_reason_is_required_to_reject(world):
    doc = _pending(world)
    client = _as(world["admin"])
    assert client.post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "  "}).status_code == 400
    assert client.post(f"/api/v1/documents/{doc.public_document_id}/reject").status_code in (400, 422)
    world["db"].refresh(doc)
    assert doc.deleted_at is None


def test_only_a_pending_document_can_be_rejected(world):
    doc = _pending(world)
    doc.status = DocumentStatus.active
    world["db"].flush()
    refused = _as(world["admin"]).post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "No longer wanted"})
    assert refused.status_code == 400
    world["db"].refresh(doc)
    assert doc.deleted_at is None and doc.status == DocumentStatus.active


def test_a_registrar_can_withdraw_their_own_submission_but_not_a_colleagues(world):
    mine = _pending(world, holder_name="Own Submission")
    theirs = create_document_record(
        db=world["db"], actor=world["colleague"], holder_name="Colleague Submission", document_type="CRT",
        department="Technology", issue_year=2026, grade_class=None, source_file=None, commit=False,
        holder_email="colleague-holder@example.com",
    )
    client = _as(world["maker"])
    assert client.post(f"/api/v1/documents/{theirs.public_document_id}/reject", data={"reason": "Not mine"}).status_code == 403
    ok = client.post(f"/api/v1/documents/{mine.public_document_id}/reject", data={"reason": "Typed it twice"})
    assert ok.status_code == 200 and ok.json()["data"]["status"] == "withdrawn"
    world["db"].refresh(mine), world["db"].refresh(theirs)
    assert mine.deleted_at is not None and theirs.deleted_at is None
    assert "document.withdrawn" in _audit_actions(world["db"], mine.public_document_id)


def test_an_auditor_and_another_institution_cannot_reject(world):
    doc = _pending(world)
    auditor = User(email="aud@flow.test", password_hash="x", role=UserRole.auditor, institution_id=world["inst"].id, password_changed_at=NOW)
    world["db"].add(auditor)
    world["db"].flush()
    auditor.institution = world["inst"]
    assert _as(auditor).post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "x y z"}).status_code == 403
    assert _as(world["outsider"]).post(f"/api/v1/documents/{doc.public_document_id}/reject", data={"reason": "x y z"}).status_code == 404


def test_a_rejected_record_no_longer_blocks_registering_it_again(world):
    first = _pending(world, holder_email="same.person@example.com")
    _as(world["admin"]).post(f"/api/v1/documents/{first.public_document_id}/reject", data={"reason": "Wrong year"})
    # Same person, type, department and year: this used to be refused as a duplicate of the rejected record.
    again = _pending(world, holder_email="same.person@example.com")
    assert again.public_document_id != first.public_document_id and again.deleted_at is None


def test_the_list_says_which_pending_records_are_the_callers_own(world):
    mine = _pending(world, holder_name="Own Submission")
    items = _as(world["maker"]).get("/api/v1/documents").json()["data"]["items"]
    assert [item["created_by_me"] for item in items if item["public_document_id"] == mine.public_document_id] == [True]
    items = _as(world["colleague"]).get("/api/v1/documents").json()["data"]["items"]
    assert [item["created_by_me"] for item in items if item["public_document_id"] == mine.public_document_id] == [False]


# -- Who decides a dispute ------------------------------------------------------------------------------------

def _disputed(w, holder_email="holder@example.com"):
    doc = _pending(w, holder_email=holder_email)
    doc.status = DocumentStatus.disputed
    doc.revoke_reason = "Issued in error"
    doc.revoked_at = NOW
    w["db"].flush()
    return doc


def test_the_institution_can_reinstate_a_disputed_document(world):
    doc = _disputed(world)
    response = _as(world["admin"]).post(
        f"/api/v1/documents/{doc.public_document_id}/dispute-decision", json={"decision": "reinstate", "note": "Our mistake"},
    )
    assert response.status_code == 200, response.text
    assert response.json()["data"]["status"] == "active"
    world["db"].refresh(doc)
    assert doc.status == DocumentStatus.active and doc.revoke_reason is None and doc.revoked_at is None
    assert "document.dispute_reinstated" in _audit_actions(world["db"], doc.public_document_id)
    mail = world["db"].query(EmailOutbox).filter(EmailOutbox.recipient == "holder@example.com").all()
    assert any("reinstated" in row.subject.lower() for row in mail)


def test_the_institution_can_uphold_the_revocation(world):
    doc = _disputed(world)
    response = _as(world["admin"]).post(
        f"/api/v1/documents/{doc.public_document_id}/dispute-decision", json={"decision": "uphold", "note": "Evidence stands"},
    )
    assert response.status_code == 200 and response.json()["data"]["status"] == "revoked"
    world["db"].refresh(doc)
    assert doc.status == DocumentStatus.revoked and doc.revoke_reason == "Issued in error"
    assert "document.dispute_upheld" in _audit_actions(world["db"], doc.public_document_id)
    from app.services.verification_service import verify_document_and_log

    assert verify_document_and_log(world["db"], doc.public_document_id, "203.0.113.9", "test")["status"] in {"REVOKED", "TAMPERED"}
    mail = world["db"].query(EmailOutbox).filter(EmailOutbox.recipient == "holder@example.com").all()
    assert any("upheld" in row.subject.lower() or "remains revoked" in row.subject.lower() for row in mail)


def test_a_dispute_decision_needs_a_disputed_document_and_the_right_person(world):
    doc = _disputed(world)
    body = {"decision": "reinstate"}
    url = f"/api/v1/documents/{doc.public_document_id}/dispute-decision"
    assert _as(world["maker"]).post(url, json=body).status_code == 403  # registrars do not decide
    assert _as(world["outsider"]).post(url, json=body).status_code == 404  # another institution cannot see it
    assert _as(world["admin"]).post(url, json={"decision": "maybe"}).status_code == 422

    active = _pending(world, holder_name="Not Disputed")
    active.status = DocumentStatus.active
    world["db"].flush()
    refused = _as(world["admin"]).post(f"/api/v1/documents/{active.public_document_id}/dispute-decision", json=body)
    assert refused.status_code == 400
    world["db"].refresh(doc)
    assert doc.status == DocumentStatus.disputed


def test_the_platform_admin_can_uphold_as_well_as_reinstate(world):
    doc = _disputed(world)
    root = User(email="root@flow.test", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    world["db"].add(root)
    world["db"].flush()
    client = _as(root)
    done = client.post(f"/api/v1/admin/disputes/{doc.public_document_id}/resolve", params={"outcome": "uphold", "resolution_note": "Confirmed"})
    assert done.status_code == 200, done.text
    world["db"].refresh(doc)
    assert doc.status == DocumentStatus.revoked

    other = _disputed(world, holder_email="second@example.com")
    assert client.post(f"/api/v1/admin/disputes/{other.public_document_id}/resolve").status_code == 200  # default still reinstates
    world["db"].refresh(other)
    assert other.status == DocumentStatus.active
