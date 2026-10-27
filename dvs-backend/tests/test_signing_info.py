"""The institution's signing panel shows the public side of its key and never the private side (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _pem(key):
    return key.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    current, earlier = Ed25519PrivateKey.generate(), Ed25519PrivateKey.generate()
    mine = Institution(name=f"Signing College {tag}", code=f"SG{tag[:4].upper()}", official_email=f"sg-{tag}@test.example", status=InstitutionStatus.approved,
                       terms_agreed_at=NOW, signing_private_key_pem="-----PRIVATE-MARKER-----", signing_public_key_pem=_pem(current),
                       signing_key_created_at=NOW, signing_key_state="active", retired_public_keys=[_pem(earlier)])
    other = Institution(name=f"Other {tag}", code=f"OX{tag[:4].upper()}", official_email=f"ox-{tag}@test.example", status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add_all([mine, other])
    db.flush()
    make = lambda inst, role, name: User(email=f"{name}-{tag}@test.example", password_hash="x", role=role, institution_id=inst.id, password_changed_at=NOW)
    admin, auditor, outsider = make(mine, UserRole.institution_admin, "a"), make(mine, UserRole.auditor, "u"), make(other, UserRole.institution_admin, "o")
    db.add_all([admin, auditor, outsider])
    db.flush()
    for i, signature in enumerate(["sig", "sig", None]):
        db.add(Document(public_document_id=f"SG-{tag}-{i}", institution_id=mine.id, holder_name="H", document_type="DEG", department="S", issue_year=2026,
                        status=DocumentStatus.active, qr_code_path="q.png", created_by=admin.id, signature=signature))
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"state": state, "auditor": auditor, "outsider": outsider, "current": current, "earlier": earlier}
    finally:
        app.dependency_overrides.clear()


def _get():
    return TestClient(app, raise_server_exceptions=False).get("/api/v1/institutions/signing-info")


def test_the_panel_shows_algorithm_key_state_fingerprint_and_the_count_of_signed_documents(world):
    response = _get()
    assert response.status_code == 200
    data = response.json()["data"]
    assert data["algorithm"] == "Ed25519" and data["file_fingerprint_algorithm"] == "SHA-256"
    assert data["key"]["state"] == "active" and data["key"]["created_at"]
    assert data["key"]["public_key_pem"].startswith("-----BEGIN PUBLIC KEY-----")
    assert len(data["key"]["fingerprint"].split(":")) == 32  # 32 bytes of SHA-256
    assert data["documents_signed"] == 2  # the unsigned one is not counted


def test_the_private_key_never_leaves_the_server(world):
    assert "PRIVATE" not in _get().text


def test_the_fingerprint_is_stable_and_names_the_key_not_the_formatting(world):
    first = _get().json()["data"]["key"]["fingerprint"]
    assert first == _get().json()["data"]["key"]["fingerprint"]
    earlier = _get().json()["data"]["earlier_keys"]
    assert len(earlier) == 1 and earlier[0] != first  # a retired key is listed under its own name


def test_an_auditor_may_look_and_another_institution_sees_only_its_own(world):
    world["state"]["user"] = world["auditor"]
    assert _get().status_code == 200
    world["state"]["user"] = world["outsider"]
    data = _get().json()["data"]
    assert data["documents_signed"] == 0 and data["key"]["public_key_pem"] is None and data["key"]["fingerprint"] is None


def test_a_visitor_with_no_sign_in_is_refused(db):
    assert TestClient(app).get("/api/v1/institutions/signing-info").status_code == 401
