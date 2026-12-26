"""The demo data is invented, works offline, verifies, and never touches a database that is already in use (real PostgreSQL)."""
import socket
from pathlib import Path

import pytest

from app.core.config import settings
from app.models.document import Document
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.services import seed_service


@pytest.fixture
def empty(db, tmp_path, monkeypatch):
    if db.query(Institution.id).first() is not None:
        pytest.fail("this test needs a test database without institutions")
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "LOGO_DIR", str(tmp_path / "logos"))
    saved = {}

    class Memory:
        def exists(self, key): return key in saved
        def read(self, key): return saved[key]
        def save(self, key, content): saved[key] = content

    monkeypatch.setattr(seed_service, "storage", lambda: Memory())
    monkeypatch.setattr(db, "commit", db.flush)
    return saved


def test_the_demo_is_invented_and_needs_no_internet(db, empty, monkeypatch, tmp_path):
    def no_internet(*_args, **_kwargs):
        raise AssertionError("the demo data tried to use the network")

    monkeypatch.setattr(socket, "getaddrinfo", no_internet)
    seed_service.seed_demo_data(db)

    institutions = db.query(Institution).all()
    assert len(institutions) == 4
    for inst in institutions:
        assert inst.name.startswith("Demo "), inst.name
        assert inst.official_email.endswith(".example.com")
        assert inst.website is None
        assert inst.logo_url == f"/assets/logos/{inst.id}.png"
        assert (Path(settings.LOGO_DIR) / f"{inst.id}.png").read_bytes().startswith(b"\x89PNG")
    assert db.query(Document).one().public_document_id == seed_service.DEMO_DOCUMENT_ID
    assert empty[f"stamped/{seed_service.DEMO_DOCUMENT_ID}.pdf"].startswith(b"%PDF")

    seed_service.seed_demo_data(db)  # every start of the server runs it again
    assert db.query(Institution).count() == 4
    assert db.query(Document).count() == 1


def test_a_database_with_its_own_institutions_is_left_alone(db, empty):
    db.add(Institution(name="Older College", code="OLDER", official_email="o@example.com", status=InstitutionStatus.approved))
    db.flush()
    users = db.query(User).count()
    seed_service.seed_demo_data(db)
    assert db.query(Institution).count() == 1
    assert db.query(Document).count() == 0
    assert db.query(User).count() == users
