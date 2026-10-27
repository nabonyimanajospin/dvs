"""Reports and lists as Excel, CSV and PDF files (real PostgreSQL)."""
import io
import uuid
from datetime import datetime, timezone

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

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    mine = Institution(name=f"Report College {tag}", code=f"RC{tag[:4].upper()}", official_email=f"rc-{tag}@test.example",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    other = Institution(name=f"Other College {tag}", code=f"OT{tag[:4].upper()}", official_email=f"ot-{tag}@test.example",
                        status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add_all([mine, other])
    db.flush()
    admin = User(email=f"admin-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=mine.id, password_changed_at=NOW)
    auditor = User(email=f"aud-{tag}@test.example", password_hash="x", role=UserRole.auditor, institution_id=mine.id, password_changed_at=NOW)
    db.add_all([admin, auditor])
    db.flush()

    def doc(inst, name, kind, status=DocumentStatus.active):
        row = Document(public_document_id=f"{inst.code}-{uuid.uuid4().hex[:8]}", institution_id=inst.id, holder_name=name, document_type=kind,
                       department="Science", issue_year=2026, status=status, qr_code_path="qr.png", created_by=admin.id, signature="s")
        db.add(row)
        return row

    first = doc(mine, "Aline Mukamana", "DEG")
    doc(mine, "=HYPERLINK(\"http://evil.example\",\"click\")", "CRT")
    doc(other, "Someone Else", "DEG")  # belongs to another institution: must never show up
    db.flush()
    db.add_all([
        VerificationLog(public_document_id=first.public_document_id, outcome="VERIFIED", institution_id=mine.id, checked_at=NOW),
        VerificationLog(public_document_id=first.public_document_id, outcome="TAMPERED", institution_id=mine.id, checked_at=NOW),
        VerificationLog(public_document_id="OTHER-1", outcome="VERIFIED", institution_id=other.id, checked_at=NOW),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"state": state, "admin": admin, "auditor": auditor, "code": mine.code, "name": mine.name}
    finally:
        app.dependency_overrides.clear()


def _get(path, **params):
    return TestClient(app, raise_server_exceptions=False).get(f"/api/v1/documents{path}", params=params)


def _sheet(response, title=None):
    workbook = load_workbook(io.BytesIO(response.content))
    return workbook[title] if title else workbook.active


def test_the_credentials_list_downloads_as_excel_with_a_header_and_only_my_rows(world):
    response = _get("/export", format="xlsx")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert ".xlsx" in response.headers["content-disposition"]
    sheet = _sheet(response)
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0][0] == "public_document_id" and rows[0][1] == "holder_name"
    holders = [row[1] for row in rows[1:]]
    assert len(holders) == 2 and "Someone Else" not in holders


def test_a_holder_named_like_a_formula_stays_text_in_excel_and_csv(world):
    sheet = _sheet(_get("/export", format="xlsx"))
    cells = [cell for row in sheet.iter_rows(min_row=2) for cell in row if isinstance(cell.value, str) and "HYPERLINK" in cell.value]
    assert cells and all(cell.data_type != "f" for cell in cells)
    csv_text = _get("/export").text
    assert "'=HYPERLINK" in csv_text  # the existing CSV protection is unchanged


def test_csv_is_still_the_default_and_unchanged(world):
    response = _get("/export")
    assert response.headers["content-type"].startswith("text/csv")
    assert response.text.splitlines()[0].startswith("public_document_id,holder_name")


def test_an_unknown_format_is_refused_before_anything_is_exported(world, db):
    response = _get("/export", format="docx")
    assert response.status_code == 400
    assert not db.query(AuditLog).filter(AuditLog.action == "export.documents").count()


def test_verification_history_and_audit_log_also_export_as_excel(world):
    for path, sheet_title in (("/verifications/export", "Checks"), ("/audit-logs/export", "Audit log")):
        response = _get(path, format="xlsx")
        assert response.status_code == 200, path
        assert _sheet(response).title == sheet_title


def test_the_report_downloads_as_pdf_excel_and_csv_with_the_same_numbers(world):
    pdf = _get("/reports/summary/export", format="pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF") and pdf.headers["content-type"] == "application/pdf"

    workbook = load_workbook(io.BytesIO(_get("/reports/summary/export", format="xlsx").content))
    assert workbook.sheetnames[0] == "Overview" and "Checks by result" in workbook.sheetnames
    overview = {row[0]: row[1] for row in workbook["Overview"].iter_rows(min_row=2, values_only=True) if row[0]}
    assert overview["Documents issued"] == 2  # mine only
    assert overview["Checks of your documents"] == 2
    assert overview["Checks that found an altered file"] == 1

    csv_text = _get("/reports/summary/export", format="csv").content.decode("utf-8-sig")
    assert world["name"] in csv_text and "Documents issued,2" in csv_text

    on_screen = _get("/reports/summary").json()["data"]
    assert on_screen["issued"]["total"] == 2 and on_screen["verifications"]["total"] == 2


def test_the_report_defaults_to_pdf_and_rejects_other_formats(world):
    assert _get("/reports/summary/export").headers["content-type"] == "application/pdf"
    assert _get("/reports/summary/export", format="gif").status_code == 400


def test_an_auditor_may_download_the_report_and_it_is_logged(world, db):
    world["state"]["user"] = world["auditor"]
    assert _get("/reports/summary/export", format="xlsx").status_code == 200
    assert db.query(AuditLog).filter(AuditLog.action == "export.report", AuditLog.actor_user_id == world["auditor"].id).count() == 1


def test_a_period_longer_than_a_year_is_refused(world):
    assert _get("/reports/summary/export", format="pdf", date_from="2024-01-01", date_to="2026-01-01").status_code == 400
