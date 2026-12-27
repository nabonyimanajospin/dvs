"""A public check never shows the full name, the grades or the PDF without a one-time code or a PIN.

Real PostgreSQL, real signing keys, called over HTTP. "Old" documents here are ones issued before an email or a PIN
was required: they must keep verifying, stay masked, and accept an email or a PIN later without touching what was
signed.
"""
import json
import uuid
from datetime import timedelta
from urllib.parse import quote

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import documents as documents_endpoint
from app.api.v1.endpoints import verification as verification_endpoint
from app.core.database import get_db
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.logs import AuditLog, VerificationLog
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services.billing_service import seed_subscription_plans
from app.services.holder_access import hash_pin
from app.services.rate_limit import InMemoryRateLimiter
from tests.test_signed_record_integrity import NOW, _issue, files, world  # noqa: F401  (fixtures)

PIN = "314159"
CODE = "271828"
EMAIL = "aline@example.com"
# Everything the issued document holds that a stranger must not read.
SECRETS = ("Aline", "Mukamana", "First Class", "Software Engineering", "Software Design", "SE101", "91.0", EMAIL, PIN)


@pytest.fixture
def client(world, files, monkeypatch):  # noqa: F811
    monkeypatch.setattr("app.services.storage.storage", lambda: files)
    monkeypatch.setattr("app.services.email_service.dispatch_email_async", lambda *args, **kwargs: None)
    monkeypatch.setattr(verification_endpoint, "generate_otp_code", lambda: CODE)
    for name in ("_rate_limiter", "_otp_request_limiter", "_otp_verify_limiter", "_verify_file_limiter"):
        monkeypatch.setattr(verification_endpoint, name, InMemoryRateLimiter(max_requests=1000, window_seconds=60))
    monkeypatch.setattr(verification_endpoint, "_pin_document_limiter", InMemoryRateLimiter(max_requests=50, window_seconds=3600))
    monkeypatch.setattr(documents_endpoint, "_dispute_limiter", InMemoryRateLimiter(max_requests=1000, window_seconds=60))
    app.dependency_overrides[get_db] = lambda: world["db"]
    app.dependency_overrides[deps.get_db] = lambda: world["db"]
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def _give(world, doc, access):  # noqa: F811
    if access == "email":
        doc.holder_email = EMAIL
    elif access == "pin":
        doc.verification_pin_hash = hash_pin(PIN)
    world["db"].commit()


def _put_in_state(world, files, state, access):  # noqa: F811
    """One document per public outcome, issued and signed the real way first."""
    db = world["db"]
    doc = _issue(world, files, expires_at=NOW - timedelta(days=1) if state == "EXPIRED" else None)
    if state in ("REVOKED", "REPLACED"):
        doc.status = DocumentStatus.revoked
        doc.revoke_reason = "Aline Mukamana did not finish First Class work"
        doc.revoked_at = NOW
    elif state == "DISPUTED":
        doc.status = DocumentStatus.disputed
    elif state == "ISSUER_ARCHIVED":
        world["inst"].status = InstitutionStatus.archived
    if state == "REPLACED":
        _issue(world, files, metadata={"reissue_of": doc.public_document_id})
    _give(world, doc, access)
    db.expire_all()
    return doc


def _url(doc, suffix=""):
    return f"/api/v1/verification/{quote(doc.public_document_id, safe='')}{suffix}"


def _as(world, role):  # noqa: F811
    user = User(email=f"{role.value}-{uuid.uuid4().hex[:6]}@example.org", password_hash="x", role=role,
                institution_id=world["inst"].id, password_changed_at=NOW)
    world["db"].add(user)
    world["db"].commit()
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return user


# -- What a stranger sees ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("access", ["nothing", "email", "pin"])
@pytest.mark.parametrize("state", ["VERIFIED", "REVOKED", "REPLACED", "EXPIRED", "DISPUTED", "ISSUER_ARCHIVED"])
def test_a_public_check_is_masked_for_every_result(client, world, files, state, access):  # noqa: F811
    doc = _put_in_state(world, files, state, access)
    response = client.get(_url(doc))
    result = response.json()["data"]

    assert result["status"] == state
    assert result["details_locked"] is True
    assert result["holder_name"] == "A**** M*******"
    for secret in SECRETS:
        assert secret not in response.text, secret
    assert result["stamped_pdf_url"] is None and result["file_sha256"] is None and result["academic_records"] == []
    assert (result["otp_available"], result["pin_available"]) == (access == "email", access == "pin")
    assert client.get(_url(doc, "/pdf")).status_code == 403


@pytest.mark.parametrize("access", ["nothing", "email", "pin"])
def test_uploading_the_genuine_file_is_masked_too(client, world, files, access):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", access)
    pdf = next(iter(files.files.values()))
    response = client.post("/api/v1/verification/verify-file", files={"file": ("c.pdf", pdf, "application/pdf")})
    assert response.json()["data"]["status"] == "VERIFIED"
    assert response.json()["data"]["public_document_id"] == doc.public_document_id
    for secret in SECRETS:
        assert secret not in response.text, secret


# -- Opening the details ----------------------------------------------------------------------------------------

@pytest.mark.parametrize("state", ["VERIFIED", "REVOKED", "REPLACED", "EXPIRED", "DISPUTED"])
def test_a_code_opens_the_details_whatever_the_state(client, world, files, state):  # noqa: F811
    doc = _put_in_state(world, files, state, "email")
    challenge = client.post(_url(doc, "/otp/request")).json()["data"]["challenge_id"]
    wrong = client.post(_url(doc, "/otp/verify"), json={"code": "000000", "challenge_id": challenge})
    assert wrong.status_code == 400
    challenge = client.post(_url(doc, "/otp/request")).json()["data"]["challenge_id"]
    opened = client.post(_url(doc, "/otp/verify"), json={"code": CODE, "challenge_id": challenge}).json()["data"]
    assert opened["status"] == state
    assert opened["holder_name"] == "Aline Mukamana" and opened["grade_class"] == "First Class"
    # Only a document that is still valid gives its PDF, code or not.
    assert client.get(_url(doc, "/pdf")).status_code == (200 if state == "VERIFIED" else 403)


def test_a_document_waiting_for_approval_gives_no_code(client, world, files):  # noqa: F811
    doc = _issue(world, files, status=DocumentStatus.pending_approval)
    _give(world, doc, "email")
    assert client.post(_url(doc, "/otp/request")).status_code == 404


def test_a_pin_opens_the_details_and_the_pdf_and_a_wrong_one_does_not(client, world, files):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", "pin")
    wrong = client.post(_url(doc, "/pin"), json={"pin": "000000"}).json()["data"]
    assert wrong["details_locked"] is True and "Aline" not in json.dumps(wrong)
    assert client.get(_url(doc, "/pdf")).status_code == 403

    right = client.post(_url(doc, "/pin"), json={"pin": PIN}).json()["data"]
    assert right["holder_name"] == "Aline Mukamana" and right["grade_class"] == "First Class"
    pdf = client.get(_url(doc, "/pdf"))
    assert pdf.status_code == 200 and pdf.content == next(iter(files.files.values()))


def test_pin_guesses_are_limited_per_document_even_from_many_addresses(client, world, files, monkeypatch):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", "pin")
    monkeypatch.setattr(verification_endpoint, "_pin_document_limiter", InMemoryRateLimiter(max_requests=3, window_seconds=3600))
    seen = [client.post(_url(doc, "/pin"), json={"pin": f"{n:06d}"}).json()["data"]["status"] for n in range(5)]
    assert seen == ["VERIFIED"] * 3 + ["RATE_LIMITED"] * 2
    # A flood of guesses never stops the free public check.
    assert client.get(_url(doc)).json()["data"]["status"] == "VERIFIED"


def test_a_holder_can_dispute_a_withdrawal_after_entering_the_code(client, world, files):  # noqa: F811
    doc = _put_in_state(world, files, "REVOKED", "email")
    address = f"/api/v1/documents/{quote(doc.public_document_id, safe='')}/dispute"
    assert client.post(address, json={"contact_email": EMAIL}).status_code == 403
    challenge = client.post(_url(doc, "/otp/request")).json()["data"]["challenge_id"]
    client.post(_url(doc, "/otp/verify"), json={"code": CODE, "challenge_id": challenge})
    done = client.post(address, json={"contact_email": EMAIL})
    assert done.status_code == 200, done.text
    assert client.get(_url(doc)).json()["data"]["status"] == "DISPUTED"


# -- Old documents with neither ---------------------------------------------------------------------------------

SIGNED = ("signature", "credential_snapshot", "snapshot_version", "stamped_file_sha256", "file_sha256",
          "stamped_pdf_key", "holder_name", "grade_class", "last_modified_at")


@pytest.mark.parametrize("body", [{"holder_email": EMAIL}, {"create_pin": True}])
def test_adding_an_email_or_a_pin_changes_nothing_that_was_signed(client, world, files, body):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", "nothing")
    before = {name: getattr(doc, name) for name in SIGNED}
    stored = dict(files.files)
    _as(world, UserRole.registrar)
    listed = client.get("/api/v1/documents?needs_holder_access=true").json()["data"]
    assert [i["public_document_id"] for i in listed["items"]] == [doc.public_document_id]
    assert listed["items"][0]["needs_holder_access"] is True

    response = client.post(f"/api/v1/documents/{doc.public_document_id}/holder-access", json=body)
    assert response.status_code == 200, response.text
    pin = response.json()["data"]["verification_pin"]
    assert response.json()["data"]["access"]["missing"] is False
    assert client.get("/api/v1/documents?needs_holder_access=true").json()["data"]["total"] == 0

    world["db"].expire_all()
    assert {name: getattr(doc, name) for name in SIGNED} == before
    assert files.files == stored
    public = client.get(_url(doc))
    assert public.json()["data"]["status"] == "VERIFIED" and "Aline" not in public.text

    entry = world["db"].query(AuditLog).filter(AuditLog.action == "document.add_holder_access").one()
    assert EMAIL not in entry.metadata_json and (pin or "no pin") not in entry.metadata_json
    if pin:
        assert len(pin) == 6 and pin.isdigit() and doc.verification_pin_hash != pin
        assert client.post(_url(doc, "/pin"), json={"pin": pin}).json()["data"]["holder_name"] == "Aline Mukamana"
    else:
        assert client.post(_url(doc, "/otp/request")).status_code == 200
        assert world["db"].query(EmailOutbox).filter(EmailOutbox.recipient == EMAIL).count() == 1


def test_who_may_add_access_and_when(client, world, files):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", "nothing")
    address = f"/api/v1/documents/{doc.public_document_id}/holder-access"
    _as(world, UserRole.auditor)
    assert client.post(address, json={"create_pin": True}).status_code == 403

    _as(world, UserRole.institution_admin)
    assert client.post(address, json={}).status_code == 422
    assert client.post(address, json={"create_pin": True, "holder_email": EMAIL}).status_code == 422
    assert client.post(address, json={"holder_email": "not an address"}).status_code == 422
    first = client.post(address, json={"create_pin": True}).json()["data"]["verification_pin"]
    # A lost PIN cannot be looked up, so a new one may be made; the old one stops working.
    second = client.post(address, json={"create_pin": True}).json()["data"]["verification_pin"]
    if first != second:
        assert client.post(_url(doc, "/pin"), json={"pin": first}).json()["data"]["details_locked"] is True
    assert client.post(address, json={"holder_email": EMAIL}).status_code == 200
    # Once there is an email, nobody can quietly send the codes somewhere else.
    assert client.post(address, json={"holder_email": "other@example.com"}).status_code == 409
    assert client.post(address, json={"create_pin": True}).status_code == 409


# -- New documents ----------------------------------------------------------------------------------------------

def _new(client, **extra):
    return client.post("/api/v1/documents", data={
        "holder_name": "Eric Niyonzima", "document_type": "CRT", "department": "Arts", "issue_year": 2026, **extra,
    })


def test_a_new_document_needs_an_email_or_a_pin(client, world, files):  # noqa: F811
    seed_subscription_plans(world["db"])
    world["inst"].billing_status, world["inst"].paid_status = "active_paid", "paid"
    _as(world, UserRole.registrar)

    refused = _new(client)
    assert refused.status_code == 422 and "PIN" in refused.json()["error"]["message"]
    assert world["db"].query(Document).filter(Document.holder_name == "Eric Niyonzima").count() == 0
    # A linked person without an email is the same as nobody.
    assert _new(client, student_id=str(world["student"].id)).status_code == 422

    with_pin = _new(client, create_pin="true")
    assert with_pin.status_code == 200, with_pin.text
    pin = with_pin.json()["data"]["verification_pin"]
    row = world["db"].query(Document).filter(Document.holder_name == "Eric Niyonzima").one()
    assert row.verification_pin_hash == hash_pin(pin)

    with_email = _new(client, holder_email=EMAIL)
    assert with_email.status_code == 200 and with_email.json()["data"]["verification_pin"] is None
    world["student"].email = EMAIL
    world["db"].commit()
    assert _new(client, student_id=str(world["student"].id)).status_code == 200


def test_a_correction_keeps_the_pin_and_is_refused_when_nothing_could_open_it(client, world, files):  # noqa: F811
    seed_subscription_plans(world["db"])
    world["inst"].billing_status, world["inst"].paid_status = "active_paid", "paid"
    doc = _put_in_state(world, files, "VERIFIED", "nothing")
    _as(world, UserRole.registrar)
    address = f"/api/v1/documents/{doc.public_document_id}/reissue"
    assert client.post(address, data={"reason": "typo"}).status_code == 422
    world["db"].expire_all()
    assert doc.status == DocumentStatus.active  # the refusal withdrew nothing

    _give(world, doc, "pin")
    done = client.post(address, data={"reason": "typo"})
    assert done.status_code == 200, done.text
    new_id = done.json()["data"]["public_document_id"]
    corrected = world["db"].query(Document).filter(Document.public_document_id == new_id).one()
    assert corrected.verification_pin_hash == hash_pin(PIN)


# -- The holder's list of checks --------------------------------------------------------------------------------

def test_a_holder_never_receives_the_internet_address_of_a_checker(client, world, files):  # noqa: F811
    doc = _put_in_state(world, files, "VERIFIED", "email")
    world["db"].add(VerificationLog(public_document_id=doc.public_document_id, institution_id=world["inst"].id,
                                    outcome="VERIFIED", requester_ip="203.0.113.77", user_agent="Checker/1.0"))
    world["db"].commit()
    app.dependency_overrides[deps.get_current_student_email] = lambda: EMAIL
    for page in ("verifications", "documents", "me"):
        response = client.get(f"/api/v1/student-portal/{page}")
        assert "203.0.113.77" not in response.text and "requester_ip" not in response.text
    checks = client.get("/api/v1/student-portal/verifications").json()["data"]
    assert checks["total"] == 1
    assert set(checks["items"][0]) == {"id", "document_id", "outcome", "checked_at"}
