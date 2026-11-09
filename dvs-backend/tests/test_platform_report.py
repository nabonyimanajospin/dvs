"""The platform administrator's report: numbers across every institution, as a page and as PDF, Excel and CSV files."""
import csv
import io
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.api import deps
from app.main import app
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog, VerificationLog
from app.models.user import User
from app.services.report_service import compute_platform_report_summary, compute_report_summary
from app.services.tabular_export import summary_to_csv, summary_to_pdf, summary_to_xlsx

NOW = datetime(2026, 11, 8, 12, 0)
START, END = NOW - timedelta(days=30), NOW + timedelta(days=1)


def _institution(db, name, status=InstitutionStatus.approved):
    inst = Institution(name=name, code=f"P{uuid.uuid4().hex[:5].upper()}", official_email=f"{uuid.uuid4().hex[:6]}@report.test",
                       status=status, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    return inst


def _document(db, inst, admin, document_type="DIP", status=DocumentStatus.active):
    public_id = f"{inst.code}-{uuid.uuid4().hex[:8]}"
    db.add(Document(public_document_id=public_id, institution_id=inst.id, holder_name="Holder", document_type=document_type,
                    department="Science", issue_year=2026, status=status, qr_code_path="qr.png", created_by=admin.id,
                    created_at=NOW - timedelta(days=2)))
    db.flush()
    return public_id


@pytest.fixture
def world(db):
    first = _institution(db, "First Polytechnic")
    second = _institution(db, "Second University")
    applicant = _institution(db, "Applicant College", InstitutionStatus.pending)
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@report.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=first.id, password_changed_at=NOW)
    super_admin = User(email=f"s-{uuid.uuid4().hex[:6]}@report.test", password_hash="x", role=UserRole.super_admin,
                       password_changed_at=NOW)
    db.add_all([admin, super_admin])
    db.flush()
    one = _document(db, first, admin, "DIP")
    _document(db, first, admin, "DEG")
    _document(db, first, admin, "DIP", DocumentStatus.pending_approval)  # waiting: not counted as issued
    two = _document(db, second, admin, "CRT")
    db.add_all([
        VerificationLog(public_document_id=one, institution_id=first.id, outcome="VERIFIED", checked_at=NOW - timedelta(days=1)),
        VerificationLog(public_document_id=one, institution_id=first.id, outcome="TAMPERED", checked_at=NOW - timedelta(days=1)),
        VerificationLog(public_document_id=two, institution_id=second.id, outcome="VERIFIED", checked_at=NOW - timedelta(days=1)),
    ])
    db.flush()
    return {"first": first, "second": second, "applicant": applicant, "admin": admin, "super_admin": super_admin}


def _activity(summary, inst):
    return next(row for row in summary["institutions"]["activity"] if row["code"] == inst.code)


def test_the_platform_report_adds_up_every_institution(db, world):
    summary = compute_platform_report_summary(db, START, END)
    first, second = _activity(summary, world["first"]), _activity(summary, world["second"])

    assert (first["issued"], first["checks"], first["warnings"]) == (2, 2, 1)
    assert (second["issued"], second["checks"], second["warnings"]) == (1, 1, 0)
    assert summary["issued"]["total"] >= 3 and summary["issued"]["waiting_approval"] >= 1
    assert summary["institutions"]["by_status"].get("pending", 0) >= 1
    # An applicant is counted, but is not an issuing institution, so it has no activity row.
    assert world["applicant"].code not in {row["code"] for row in summary["institutions"]["activity"]}


def test_an_institution_report_still_shows_only_its_own_figures(db, world):
    own = compute_report_summary(db, world["second"].id, START, END)
    assert own["issued"]["total"] == 1 and own["verifications"]["total"] == 1
    assert "institutions" not in own


def _sample_summary():
    return {
        "period": {"from": "2026-10-09", "to": "2026-11-07"},
        "issued": {"total": 3, "by_type": {"DIP": 2, "DEG": 1}, "by_department": {"Science": 3},
                   "by_status": {"active": 3}, "waiting_approval": 1, "by_day": [{"day": "2026-11-06", "count": 3}]},
        "verifications": {"total": 3, "by_outcome": {"VERIFIED": 2, "TAMPERED": 1},
                          "by_day": [{"day": "2026-11-07", "count": 3}], "warnings": {"TAMPERED": 1, "REVOKED": 0}},
        "institutions": {"total": 3, "new_applications": 1, "by_status": {"approved": 2, "pending": 1},
                         "activity": [{"name": "First Polytechnic", "code": "FP", "status": "approved",
                                       "issued": 2, "checks": 2, "warnings": 1}]},
    }


def test_the_files_use_readable_names_and_say_what_they_are():
    summary = _sample_summary()

    text = summary_to_csv(summary, "All institutions", generated_by="admin@dvs.rw")
    rows = list(csv.reader(io.StringIO(text)))
    assert rows[0] == ["Platform report"]
    assert any(row[:1] == ["Generated"] and "admin@dvs.rw" in row[1] for row in rows)
    assert ["Diploma", "2"] in rows and ["Applied, not yet reviewed", "1"] in rows  # not "DIP" or "pending"
    assert ["First Polytechnic", "FP", "Approved", "2", "2", "1"] in rows

    sheet = load_workbook(io.BytesIO(summary_to_xlsx(summary, "All institutions"))).worksheets[0]
    assert sheet["A1"].value == "Platform report" and sheet["A2"].value == "All institutions"
    assert sheet["A7"].value == "Measure"  # the table starts below the title block
    assert sheet.freeze_panes == "A8"

    pdf = summary_to_pdf(summary, "All institutions", generated_by="admin@dvs.rw")
    assert pdf.startswith(b"%PDF") and len(pdf) > 1500


def test_an_institution_file_keeps_its_own_wording():
    summary = _sample_summary()
    del summary["institutions"]
    rows = list(csv.reader(io.StringIO(summary_to_csv(summary, "First Polytechnic"))))
    assert rows[0] == ["Issuance and verification report"]
    assert ["Institution", "First Polytechnic"] in rows
    assert ["Checks of your documents", "3"] in rows
    assert not any(row[:1] == ["Institution activity"] for row in rows)


def test_only_the_platform_administrator_can_see_or_download_it_and_a_download_is_recorded(db, world):
    app.dependency_overrides[deps.get_db] = lambda: db
    client = TestClient(app, raise_server_exceptions=False)
    try:
        app.dependency_overrides[deps.get_current_user] = lambda: world["admin"]
        assert client.get("/api/v1/admin/reports/summary").status_code == 403
        assert client.get("/api/v1/admin/reports/summary/export?format=pdf").status_code == 403

        app.dependency_overrides[deps.get_current_user] = lambda: world["super_admin"]
        page = client.get("/api/v1/admin/reports/summary")
        assert page.status_code == 200 and "institutions" in page.json()["data"]
        download = client.get("/api/v1/admin/reports/summary/export?format=xlsx")
        assert download.status_code == 200
        assert "dvs_platform_report_" in download.headers["content-disposition"]
        assert client.get("/api/v1/admin/reports/summary/export?format=exe").status_code == 400
        assert db.query(AuditLog).filter(AuditLog.action == "export.platform_report",
                                         AuditLog.actor_user_id == world["super_admin"].id).count() == 1
    finally:
        app.dependency_overrides.clear()


def test_the_administrator_can_see_one_institution_with_the_same_figures_it_sees_itself(db, world):
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: world["super_admin"]
    client = TestClient(app, raise_server_exceptions=False)
    period = {"date_from": (NOW - timedelta(days=30)).date().isoformat(), "date_to": NOW.date().isoformat()}
    try:
        code = world["first"].code
        one = client.get("/api/v1/admin/reports/summary", params={**period, "institution": code.lower()}).json()["data"]
        assert one["institution"] == {"name": "First Polytechnic", "code": code, "status": "approved"}
        assert one["issued"]["total"] == 2 and one["issued"]["waiting_approval"] == 1
        assert one["verifications"]["total"] == 2
        assert "activity" not in one.get("institutions", {})  # one institution: no platform-wide table

        own = compute_report_summary(db, world["first"].id, *_period_bounds(period))
        assert one["issued"] == own["issued"] and one["verifications"] == own["verifications"]

        file = client.get("/api/v1/admin/reports/summary/export", params={**period, "institution": code, "format": "csv"})
        assert file.status_code == 200
        assert f"dvs_report_{code}_" in file.headers["content-disposition"]
        assert "First Polytechnic" in file.content.decode("utf-8-sig")

        missing = client.get("/api/v1/admin/reports/summary", params={**period, "institution": "NOPE-NOT-REAL"})
        assert missing.status_code == 404
    finally:
        app.dependency_overrides.clear()


def _period_bounds(period):
    from app.api.v1.endpoints.documents import _report_period

    return _report_period(period["date_from"], period["date_to"])
