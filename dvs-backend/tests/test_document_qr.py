"""The QR panel: preview, download, regenerate, and who may do each (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core.config import settings
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
PNG = b"\x89PNG\r\n\x1a\n"


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    inst = Institution(name=f"QR College {tag}", code=f"QR{tag[:4].upper()}", official_email=f"qr-{tag}@test.example",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    other = Institution(name=f"Other College {tag}", code=f"OC{tag[:4].upper()}", official_email=f"oc-{tag}@test.example",
                        status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add_all([inst, other])
    db.flush()
    admin = User(email=f"admin-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id, password_changed_at=NOW)
    auditor = User(email=f"auditor-{tag}@test.example", password_hash="x", role=UserRole.auditor, institution_id=inst.id, password_changed_at=NOW)
    stranger = User(email=f"stranger-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=other.id, password_changed_at=NOW)
    db.add_all([admin, auditor, stranger])
    db.flush()
    public_id = f"QR-{tag}-1"
    db.add(Document(public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type="DEG", department="Science",
                    issue_year=2026, status=DocumentStatus.active, qr_code_path="qr.png", created_by=admin.id, signature="sig"))
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"id": public_id, "admin": admin, "auditor": auditor, "stranger": stranger, "state": state}
    finally:
        app.dependency_overrides.clear()


def _client():
    return TestClient(app, raise_server_exceptions=False)


def _audit_actions(db, public_id):
    return [row.action for row in db.query(AuditLog).filter(AuditLog.target_id == public_id).all()]


def test_the_qr_image_is_a_png_shown_inline(world):
    response = _client().get(f"/api/v1/documents/{world['id']}/qr")
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content.startswith(PNG)
    assert response.headers["content-disposition"].startswith("inline")
    assert "no-store" in response.headers["cache-control"]


def test_downloading_the_qr_is_an_attachment_and_is_recorded(world, db):
    response = _client().get(f"/api/v1/documents/{world['id']}/qr?download=true")
    assert response.status_code == 200
    assert response.headers["content-disposition"].startswith("attachment")
    assert "document.qr_downloaded" in _audit_actions(db, world["id"])


def test_the_preview_alone_leaves_no_audit_entry(world, db):
    _client().get(f"/api/v1/documents/{world['id']}/qr")
    assert "document.qr_downloaded" not in _audit_actions(db, world["id"])


def test_regenerating_records_who_did_it_and_returns_a_fresh_image(world, db):
    response = _client().post(f"/api/v1/documents/{world['id']}/qr/regenerate")
    assert response.status_code == 200 and response.content.startswith(PNG)
    assert "document.qr_regenerated" in _audit_actions(db, world["id"])
    # It appears in the document's own history, in plain words.
    history = _client().get(f"/api/v1/documents/{world['id']}/history").json()["data"]
    assert "QR image regenerated" in [event["label"] for event in history["timeline"]]


def test_the_qr_points_at_the_documents_permanent_page(world):
    history = _client().get(f"/api/v1/documents/{world['id']}/history").json()["data"]
    assert history["qr"]["verify_url"] == f"{settings.VERIFY_BASE_URL}/{world['id']}"


def test_an_auditor_may_look_but_not_regenerate(world):
    world["state"]["user"] = world["auditor"]
    assert _client().get(f"/api/v1/documents/{world['id']}/qr").status_code == 200
    assert _client().post(f"/api/v1/documents/{world['id']}/qr/regenerate").status_code == 403


def test_another_institution_cannot_reach_the_qr(world):
    world["state"]["user"] = world["stranger"]
    assert _client().get(f"/api/v1/documents/{world['id']}/qr").status_code == 404
    assert _client().post(f"/api/v1/documents/{world['id']}/qr/regenerate").status_code == 404


def test_a_missing_or_odd_id_is_refused_cleanly(world):
    assert _client().get("/api/v1/documents/NOPE-0000/qr").status_code == 404
    assert _client().get("/api/v1/documents/bad%20id%3B/qr").status_code == 400
