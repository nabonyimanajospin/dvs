"""Everyone at an institution can read its settings; only its admin can change them (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def college(db):
    tag = uuid.uuid4().hex[:6].upper()
    inst = Institution(name=f"Settings College {tag}", code=f"ST{tag}", official_email=f"st-{tag.lower()}@example.com",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW, holder_label="Member", default_qr_position="top_left")
    db.add(inst)
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield inst
    finally:
        app.dependency_overrides.clear()


def _signed_in(db, inst: Institution, role: UserRole) -> TestClient:
    user = User(email=f"{role.value}-{inst.code.lower()}@example.com", password_hash="x", role=role, institution_id=inst.id, password_changed_at=NOW)
    db.add(user)
    db.flush()
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize("role", [UserRole.institution_admin, UserRole.registrar, UserRole.auditor])
def test_every_role_at_the_institution_reads_its_own_settings(db, college, role):
    response = _signed_in(db, college, role).get("/api/v1/institutions/settings")
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["id"], data["holder_label"], data["default_qr_position"]) == (str(college.id), "Member", "top_left")


@pytest.mark.parametrize("role", [UserRole.registrar, UserRole.auditor])
def test_only_the_admin_changes_them(db, college, role):
    client = _signed_in(db, college, role)
    assert client.patch("/api/v1/institutions/settings", json={"holder_label": "Changed"}).status_code == 403
    assert client.post("/api/v1/institutions/settings/logo", files={"logo_file": ("l.png", b"x", "image/png")}).status_code == 403
    db.refresh(college)
    assert college.holder_label == "Member"
