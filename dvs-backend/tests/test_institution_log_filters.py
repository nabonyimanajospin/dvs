"""Search and date filters on the institution's verification and audit-log lists (real PostgreSQL)."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog, VerificationLog
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _institution(code: str) -> Institution:
    return Institution(
        name=f"Institution {code}", code=code, official_email=f"{code.lower()}@filters.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )


def _document(inst: Institution, issuer: User, public_id: str) -> Document:
    return Document(
        public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type="DEG",
        department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="qr.png",
        created_by=issuer.id,
    )


@pytest.fixture
def world(db):
    a, b = _institution("FLA"), _institution("FLB")
    db.add_all([a, b])
    db.flush()
    admin_a = User(email=f"a-{uuid.uuid4().hex[:6]}@filters.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=a.id, password_changed_at=NOW)
    admin_b = User(email=f"b-{uuid.uuid4().hex[:6]}@filters.test", password_hash="x", role=UserRole.institution_admin,
                   institution_id=b.id, password_changed_at=NOW)
    db.add_all([admin_a, admin_b])
    db.flush()
    tag = uuid.uuid4().hex[:6]
    doc_a, doc_a2, doc_b = f"FLA-{tag}-1", f"FLA-{tag}-2", f"FLB-{tag}-1"
    db.add_all([_document(a, admin_a, doc_a), _document(a, admin_a, doc_a2), _document(b, admin_b, doc_b)])
    db.flush()

    day = lambda days_ago: NOW - timedelta(days=days_ago)
    db.add_all([
        VerificationLog(public_document_id=doc_a, institution_id=a.id, outcome="VERIFIED", requester_ip="1.1.1.1", checked_at=day(1)),
        VerificationLog(public_document_id=doc_a, institution_id=a.id, outcome="NOT_FOUND", requester_ip="1.1.1.2", checked_at=day(10)),
        VerificationLog(public_document_id=doc_a2, institution_id=a.id, outcome="VERIFIED", requester_ip="1.1.1.3", checked_at=day(20)),
        VerificationLog(public_document_id=doc_b, institution_id=b.id, outcome="VERIFIED", requester_ip="9.9.9.9", checked_at=day(1)),
    ])
    db.add_all([
        AuditLog(actor_user_id=admin_a.id, actor_role="institution_admin", action="document.approve",
                 target_type="document", target_id=doc_a, created_at=day(1)),
        AuditLog(actor_user_id=admin_a.id, actor_role="institution_admin", action="user.create",
                 target_type="user", target_id=str(admin_a.id), created_at=day(15)),
        AuditLog(actor_user_id=admin_b.id, actor_role="institution_admin", action="document.revoke",
                 target_type="document", target_id=doc_b, created_at=day(1)),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin_a
    try:
        yield {"doc_a": doc_a, "doc_a2": doc_a2, "doc_b": doc_b, "tag": tag}
    finally:
        app.dependency_overrides.clear()


def _get(path: str, **params):
    client = TestClient(app, raise_server_exceptions=False)
    return client.get(f"/api/v1/documents{path}", params=params)


def _day(days_ago: int) -> str:
    return (NOW - timedelta(days=days_ago)).date().isoformat()


# ── verifications ─────────────────────────────────────────────────────────────

def test_verifications_without_filters_show_only_this_institution(world):
    data = _get("/verifications").json()["data"]
    assert data["total"] == 3
    assert {item["document_id"] for item in data["items"]} == {world["doc_a"], world["doc_a2"]}
    assert data["summary"]["total"] == 3


def test_outcome_filter_narrows_the_list_but_not_the_summary(world):
    data = _get("/verifications", outcome="not_found").json()["data"]
    assert data["total"] == 1
    assert [item["outcome"] for item in data["items"]] == ["NOT_FOUND"]
    assert data["summary"]["verified"] == 2  # overall numbers stay overall


def test_unknown_outcome_is_rejected(world):
    assert _get("/verifications", outcome="MADE_UP").status_code == 400


def test_document_id_search_and_date_range(world):
    by_id = _get("/verifications", search=world["doc_a2"]).json()["data"]
    assert by_id["total"] == 1 and by_id["items"][0]["document_id"] == world["doc_a2"]

    recent = _get("/verifications", date_from=_day(5)).json()["data"]
    assert recent["total"] == 1  # only the 1-day-old check of this institution

    window = _get("/verifications", date_from=_day(12), date_to=_day(8)).json()["data"]
    assert window["total"] == 1 and window["items"][0]["outcome"] == "NOT_FOUND"


def test_the_end_day_is_included(world):
    today = _get("/verifications", date_from=_day(1), date_to=_day(1)).json()["data"]
    assert today["total"] == 1


def test_search_never_reaches_another_institutions_logs(world):
    assert _get("/verifications", search=world["doc_b"]).json()["data"]["total"] == 0
    assert _get("/verifications", search="9.9.9.9").json()["data"]["total"] == 0


def test_percent_and_underscore_are_matched_literally(world):
    assert _get("/verifications", search="%").json()["data"]["total"] == 0
    assert _get("/verifications", search="_").json()["data"]["total"] == 0


def test_bad_dates_are_rejected(world):
    assert _get("/verifications", date_from="31/10/2026").status_code == 400
    assert _get("/verifications", date_from="2026-10-10", date_to="2026-10-01").status_code == 400


# ── audit log ─────────────────────────────────────────────────────────────────

def test_audit_log_search_matches_action_or_target(world):
    by_action = _get("/audit-logs", search="approve").json()["data"]
    assert [row["action"] for row in by_action["items"]] == ["document.approve"]

    by_target = _get("/audit-logs", search=world["doc_a"]).json()["data"]
    assert by_target["total"] == 1


def test_audit_log_dates_and_isolation(world):
    everything = _get("/audit-logs").json()["data"]
    assert {row["action"] for row in everything["items"]} == {"document.approve", "user.create"}  # not document.revoke

    old = _get("/audit-logs", date_to=_day(10)).json()["data"]
    assert [row["action"] for row in old["items"]] == ["user.create"]

    assert _get("/audit-logs", search="revoke").json()["data"]["total"] == 0  # B's entry stays hidden


def test_documents_list_search_treats_percent_literally(world):
    response = _get("", search="%")
    assert response.status_code == 200
    assert response.json()["data"]["total"] == 0
