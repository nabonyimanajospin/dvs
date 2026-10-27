"""The platform administrator can export every institution as CSV or Excel (real PostgreSQL)."""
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
from app.models.logs import AuditLog
from app.models.student import Student
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    approved = Institution(name=f"Approved {tag}", code=f"AP{tag[:4].upper()}", official_email=f"ap-{tag}@test.example", status=InstitutionStatus.approved,
                           terms_agreed_at=NOW, institution_type="University")
    trouble = Institution(name=f'=HYPERLINK("http://evil.example","x") {tag}', code=f"TR{tag[:4].upper()}", official_email=f"tr-{tag}@test.example",
                          status=InstitutionStatus.pending)
    db.add_all([approved, trouble])
    db.flush()
    admin = User(email=f"admin-{tag}@test.example", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    inst_admin = User(email=f"ia-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=approved.id, password_changed_at=NOW)
    db.add_all([admin, inst_admin])
    db.flush()
    for i in range(3):
        db.add(Document(public_document_id=f"AP-{tag}-{i}", institution_id=approved.id, holder_name="H", document_type="DEG", department="S", issue_year=2026,
                        status=DocumentStatus.active, qr_code_path="q.png", created_by=admin.id, signature="s"))
    db.add(Student(institution_id=approved.id, student_number="S1", full_name="Holder One", program="P", department="D", level="L", enrollment_year=2022, graduation_year=2026, created_by=admin.id))
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": admin}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"state": state, "admin": admin, "inst_admin": inst_admin, "approved": approved, "tag": tag}
    finally:
        app.dependency_overrides.clear()


def _get(**params):
    return TestClient(app, raise_server_exceptions=False).get("/api/v1/admin/institutions/export", params=params)


def test_the_csv_lists_institutions_with_their_document_and_holder_counts(world):
    response = _get()
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/csv")
    lines = response.text.splitlines()
    assert lines[0] == "code,name,type,status,official_email,accreditation_body,registered,documents,holders"
    mine = next(line for line in lines if line.startswith(world["approved"].code))
    assert mine.endswith(",3,1") and ",approved," in mine


def test_excel_works_and_a_formula_in_a_name_stays_text(world):
    response = _get(format="xlsx")
    assert response.status_code == 200 and ".xlsx" in response.headers["content-disposition"]
    sheet = load_workbook(io.BytesIO(response.content)).active
    cells = [cell for row in sheet.iter_rows(min_row=2) for cell in row if isinstance(cell.value, str) and "HYPERLINK" in cell.value]
    assert cells and all(cell.data_type != "f" for cell in cells)
    assert "'=HYPERLINK" in _get().text  # and in CSV the existing protection applies


def test_one_status_can_be_exported_on_its_own(world):
    lines = _get(status="pending").text.splitlines()[1:]
    assert lines and all(",pending," in line for line in lines)
    assert not any(line.startswith(world["approved"].code) for line in lines)


def test_a_bad_status_or_format_is_refused_without_an_export_being_recorded(world, db):
    assert _get(status="nonsense").status_code == 400
    assert _get(format="docx").status_code == 400
    assert not db.query(AuditLog).filter(AuditLog.action == "export.institutions").count()


def test_each_export_is_recorded_for_the_audit_trail(world, db):
    _get(format="xlsx")
    entry = db.query(AuditLog).filter(AuditLog.action == "export.institutions", AuditLog.actor_user_id == world["admin"].id).one()
    assert "xlsx" in entry.metadata_json


def test_only_the_platform_administrator_may_export_every_institution(world):
    world["state"]["user"] = world["inst_admin"]
    assert _get().status_code == 403
    assert TestClient(app).get("/api/v1/admin/institutions/export").status_code in (401, 403)
