"""Institution report numbers (real PostgreSQL)."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import VerificationLog
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _institution(code: str) -> Institution:
    return Institution(
        name=f"Institution {code}", code=code, official_email=f"{code.lower()}@reports.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )


def _document(inst, issuer, public_id, doc_type, status, days_ago, deleted=False):
    return Document(
        public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type=doc_type,
        department="Science", issue_year=2026, status=status, qr_code_path="qr.png", created_by=issuer.id,
        created_at=NOW - timedelta(days=days_ago), deleted_at=NOW if deleted else None,
    )


@pytest.fixture
def world(db):
    a, b = _institution("RPA"), _institution("RPB")
    db.add_all([a, b])
    db.flush()
    admin_a = User(email=f"a-{uuid.uuid4().hex[:6]}@reports.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=a.id, password_changed_at=NOW)
    admin_b = User(email=f"b-{uuid.uuid4().hex[:6]}@reports.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=b.id, password_changed_at=NOW)
    db.add_all([admin_a, admin_b])
    db.flush()
    tag = uuid.uuid4().hex[:6]
    ids = {n: f"RP-{tag}-{n}" for n in range(1, 7)}
    db.add_all([
        _document(a, admin_a, ids[1], "DEG", DocumentStatus.active, 2),
        _document(a, admin_a, ids[2], "DEG", DocumentStatus.active, 3),
        _document(a, admin_a, ids[3], "CRT", DocumentStatus.revoked, 5),
        _document(a, admin_a, ids[4], "CRT", DocumentStatus.active, 60),            # outside the default period
        _document(a, admin_a, ids[5], "CRT", DocumentStatus.active, 1, deleted=True),  # deleted: not counted
        _document(b, admin_b, ids[6], "DEG", DocumentStatus.active, 1),             # another institution
    ])
    db.flush()
    day = lambda n: NOW - timedelta(days=n)
    db.add_all([
        VerificationLog(public_document_id=ids[1], institution_id=a.id, outcome="VERIFIED", requester_ip="1.1.1.1", checked_at=day(1)),
        VerificationLog(public_document_id=ids[1], institution_id=a.id, outcome="VERIFIED", requester_ip="1.1.1.2", checked_at=day(1)),
        VerificationLog(public_document_id=ids[2], institution_id=a.id, outcome="TAMPERED", requester_ip="1.1.1.3", checked_at=day(4)),
        VerificationLog(public_document_id=ids[3], institution_id=a.id, outcome="REVOKED", requester_ip="1.1.1.4", checked_at=day(6)),
        VerificationLog(public_document_id=ids[1], institution_id=a.id, outcome="VERIFIED", requester_ip="1.1.1.5", checked_at=day(90)),
        VerificationLog(public_document_id=ids[6], institution_id=b.id, outcome="VERIFIED", requester_ip="9.9.9.9", checked_at=day(1)),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin_a
    try:
        yield
    finally:
        app.dependency_overrides.clear()


def _summary(**params):
    response = TestClient(app, raise_server_exceptions=False).get("/api/v1/documents/reports/summary", params=params)
    return response


def test_default_period_counts_only_this_institutions_live_documents(world):
    data = _summary().json()["data"]
    assert data["issued"]["total"] == 3                       # not the old, deleted or other institution's
    assert data["issued"]["by_type"] == {"DEG": 2, "CRT": 1}
    assert data["issued"]["by_status"] == {"active": 2, "revoked": 1}
    assert sum(item["count"] for item in data["issued"]["by_day"]) == 3


def test_verifications_are_counted_by_result_and_warnings_are_called_out(world):
    data = _summary().json()["data"]["verifications"]
    assert data["total"] == 4                                 # the 90-day-old and other institution's are out
    assert data["by_outcome"] == {"VERIFIED": 2, "TAMPERED": 1, "REVOKED": 1}
    assert data["warnings"]["TAMPERED"] == 1 and data["warnings"]["REVOKED"] == 1
    assert data["warnings"]["KEY_REVOKED"] == 0


def test_a_wider_period_includes_older_records(world):
    start = (NOW - timedelta(days=120)).date().isoformat()
    data = _summary(date_from=start).json()["data"]
    assert data["issued"]["total"] == 4
    assert data["verifications"]["total"] == 5


def test_the_end_day_is_included_and_the_period_is_reported(world):
    day = (NOW - timedelta(days=2)).date().isoformat()
    data = _summary(date_from=day, date_to=day).json()["data"]
    assert data["period"] == {"from": day, "to": day}
    assert data["issued"]["total"] == 1


def test_bad_or_huge_periods_are_refused(world):
    assert _summary(date_from="10/10/2026").status_code == 400
    assert _summary(date_from="2026-10-10", date_to="2026-10-01").status_code == 400
    assert _summary(date_from="2020-01-01", date_to="2026-01-01").status_code == 400
