"""The platform administrator's search: institutions, users and documents from one box; nobody else may use it."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:5].upper()
    inst = Institution(name=f"Zebra Polytechnic {tag}", code=f"ZP{tag}", official_email=f"office-{tag.lower()}@zebra.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    staff = User(email=f"registrar-{tag.lower()}@zebra.test", password_hash="x", role=UserRole.registrar,
                 institution_id=inst.id, password_changed_at=NOW)
    gone = User(email=f"gone-{tag.lower()}@zebra.test", password_hash="x", role=UserRole.registrar,
                institution_id=inst.id, password_changed_at=NOW, deleted_at=NOW)
    root = User(email=f"root-{uuid.uuid4().hex[:8]}@platform.test", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    db.add_all([staff, gone, root])
    db.flush()
    db.add(Document(public_document_id=f"ZP{tag}-DEG-2026-1", institution_id=inst.id, holder_name=f"Uwase {tag}",
                    document_type="DEG", department="Science", issue_year=2026, status=DocumentStatus.active,
                    qr_code_path="qr.png", created_by=staff.id))
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield {"tag": tag, "inst": inst, "staff": staff, "root": root}
    finally:
        app.dependency_overrides.clear()


def _search(user, q):
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app, raise_server_exceptions=False).get("/api/v1/admin/search", params={"q": q})


def test_one_box_finds_institutions_users_and_documents(world):
    tag = world["tag"]
    data = _search(world["root"], tag.lower()).json()["data"]
    assert [i["code"] for i in data["institutions"]] == [f"ZP{tag}"]
    assert [u["email"] for u in data["users"]] == [f"registrar-{tag.lower()}@zebra.test"]  # a deleted user is not found
    assert data["users"][0]["institution_name"] == f"Zebra Polytechnic {tag}"
    assert data["documents"][0]["public_document_id"] == f"ZP{tag}-DEG-2026-1"
    assert data["documents"][0]["institution_name"] == f"Zebra Polytechnic {tag}"

    by_holder = _search(world["root"], f"uwase {tag}").json()["data"]
    assert len(by_holder["documents"]) == 1


def test_too_short_a_search_returns_nothing_and_wildcards_are_plain_text(world):
    assert _search(world["root"], "z").json()["data"] == {"institutions": [], "users": [], "documents": []}
    assert _search(world["root"], "%%").json()["data"]["institutions"] == []


def test_only_the_platform_administrator_may_search(world):
    assert _search(world["staff"], world["tag"]).status_code == 403
