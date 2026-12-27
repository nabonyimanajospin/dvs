"""The demo data is invented, works offline, verifies, and never touches a database that is already in use (real PostgreSQL)."""
import json
import socket
import uuid
from datetime import datetime
from pathlib import Path

import pytest
from sqlalchemy import update

from app.core.config import settings
from app.models.document import Document
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.services import seed_service, verification_service
from app.services.evidence_metadata import metadata_canonical_hash
from app.services.signing import sign_document_for_institution
from app.services.verification_service import verify_document_and_log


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
    monkeypatch.setattr(verification_service, "storage", lambda: Memory())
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


# -- The demo document is signed like every other document --------------------------------------------------------

def _answer(db):
    db.expire_all()  # read the row as it is stored now
    return verify_document_and_log(db=db, public_document_id=seed_service.DEMO_DOCUMENT_ID,
                                   requester_ip=uuid.uuid4().hex[:12], user_agent="pytest")["status"]


def test_the_demo_document_uses_the_current_signing_format_and_verifies(db, empty):
    seed_service.seed_demo_data(db)
    doc = db.query(Document).one()
    assert doc.snapshot_version == 2
    assert json.loads(doc.credential_snapshot)["grade_class"] == doc.grade_class == seed_service.DEMO_GRADE
    assert _answer(db) == "VERIFIED"


@pytest.mark.parametrize("change", [
    {"grade_class": "Pass"},
    {"holder_name": "Somebody Else"},
    {"expires_at": datetime(2090, 1, 1)},
    {"document_metadata": {"gpa": 4.0}},
])
def test_a_change_made_in_the_database_to_the_demo_document_is_caught(db, empty, change):
    seed_service.seed_demo_data(db)
    db.execute(update(Document).values(**change))
    assert _answer(db) == "TAMPERED"


def _row(db):
    db.expire_all()
    doc = db.query(Document).one()
    return {c.name: getattr(doc, c.name) for c in Document.__table__.columns}


@pytest.mark.parametrize("file_is_missing", [False, True])
def test_a_demo_document_that_already_exists_is_never_changed(db, empty, file_is_missing):
    """One signed in the old format, as earlier versions made it, stays exactly as it is."""
    seed_service.seed_demo_data(db)
    doc = db.query(Document).one()
    old_signature = sign_document_for_institution(
        db=db, institution=doc.institution, public_document_id=doc.public_document_id, holder_name=doc.holder_name,
        document_type=doc.document_type, department=doc.department, issue_year=doc.issue_year,
        file_sha256=doc.file_sha256, metadata_hash=metadata_canonical_hash(doc.document_metadata),
    )
    db.execute(update(Document).values(signature=old_signature, credential_snapshot=None, snapshot_version=None))
    if file_is_missing:
        empty.clear()
    before, files_before = _row(db), dict(empty)

    seed_service.seed_demo_data(db)

    assert _row(db) == before
    assert empty == files_before
    if not file_is_missing:
        assert _answer(db) == "VERIFIED"


def test_a_demo_document_without_its_file_is_not_added_and_the_next_start_tries_again(db, empty, monkeypatch):
    working = seed_service.storage

    class Broken:
        def save(self, key, content): raise OSError("storage is down")

    monkeypatch.setattr(seed_service, "storage", lambda: Broken())
    seed_service.seed_demo_data(db)
    assert db.query(Institution).count() == 4
    assert db.query(Document).count() == 0

    monkeypatch.setattr(seed_service, "storage", working)
    seed_service.seed_demo_data(db)
    assert _answer(db) == "VERIFIED"
