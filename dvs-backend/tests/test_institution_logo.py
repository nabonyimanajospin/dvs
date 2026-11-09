"""An uploaded logo can be saved with the rest of the settings, replaced by a link, and removed (real PostgreSQL)."""
import struct
import uuid
import zlib
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.core.config import settings
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.schemas.institution import InstitutionSettingsUpdate

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _png() -> bytes:
    """A real 1x1 PNG."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    header = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"\x00\xff\xff\xff")) + chunk(b"IEND", b"")


@pytest.fixture
def admin(db, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "LOGO_DIR", str(tmp_path))
    tag = uuid.uuid4().hex[:6].upper()
    inst = Institution(name=f"Logo College {tag}", code=f"LG{tag}", official_email=f"lg-{tag.lower()}@logo.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    user = User(email=f"admin-{tag.lower()}@logo.test", password_hash="x", role=UserRole.institution_admin,
                institution_id=inst.id, password_changed_at=NOW)
    db.add(user)
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: user
    try:
        yield inst
    finally:
        app.dependency_overrides.clear()


def _client() -> TestClient:
    return TestClient(app, raise_server_exceptions=False)


def test_an_uploaded_logo_survives_saving_the_settings(admin):
    client = _client()
    uploaded = client.post("/api/v1/institutions/settings/logo", files={"logo_file": ("logo.png", _png(), "image/png")})
    assert uploaded.status_code == 200, uploaded.text
    logo_url = uploaded.json()["data"]["logo_url"]
    assert logo_url == f"/assets/logos/{admin.id}.png"

    # The settings form sends the stored path back when the rest of the settings are saved.
    saved = client.patch("/api/v1/institutions/settings", json={"logo_url": logo_url, "holder_label": "Student"})
    assert saved.status_code == 200, saved.text
    assert saved.json()["data"]["logo_url"] == logo_url


def test_another_institutions_stored_logo_cannot_be_borrowed(admin):
    other = f"/assets/logos/{uuid.uuid4()}.png"
    response = _client().patch("/api/v1/institutions/settings", json={"logo_url": other})
    assert response.status_code == 422
    assert "Upload logo" in response.text


def test_a_link_still_needs_http_and_an_empty_value_removes_the_logo(admin):
    client = _client()
    assert client.patch("/api/v1/institutions/settings", json={"logo_url": "javascript:alert(1)"}).status_code == 422
    assert client.patch("/api/v1/institutions/settings", json={"logo_url": "/etc/passwd"}).status_code == 422

    linked = client.patch("/api/v1/institutions/settings", json={"logo_url": "https://college.example/logo.png"})
    assert linked.json()["data"]["logo_url"] == "https://college.example/logo.png"

    removed = client.patch("/api/v1/institutions/settings", json={"logo_url": ""})
    assert removed.status_code == 200
    assert removed.json()["data"]["logo_url"] is None


def test_the_stored_path_pattern_is_strict():
    ok = InstitutionSettingsUpdate(logo_url="/assets/logos/0b7c1f2e-1111-4a2b-9c3d-123456789abc.webp")
    assert ok.logo_url.endswith(".webp")
    for bad in ["/assets/logos/../secrets.png", "/assets/logos/abc.svg", "/assets/logos/x.png?y=1", "/other/logo.png"]:
        with pytest.raises(ValueError):
            InstitutionSettingsUpdate(logo_url=bad)
