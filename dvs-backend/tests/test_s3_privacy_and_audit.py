"""Privacy and audit fixes from the endpoint audit (slice S3)."""
import io
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import batches as batch_endpoints
from app.main import app
from app.models.certificate_batch import CertificateBatch
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.student import Student
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


@pytest.fixture
def world(db):
    inst = Institution(
        name="Privacy University", code=f"PV{uuid.uuid4().hex[:4].upper()}", official_email="office@privacy.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()

    def make(role, tag):
        user = User(
            email=f"{tag}-{uuid.uuid4().hex[:6]}@privacy.test", password_hash="x", role=role,
            institution_id=inst.id, password_changed_at=NOW,
        )
        db.add(user)
        db.flush()
        return user

    admin, registrar, auditor = make(UserRole.institution_admin, "admin"), make(UserRole.registrar, "reg"), make(UserRole.auditor, "aud")
    doc = Document(
        public_document_id=f"{inst.code}-DOC-{uuid.uuid4().hex[:6]}", institution_id=inst.id, holder_name="Holder One",
        holder_email="holder.one@example.com", document_type="DEG", department="Science", issue_year=2026,
        status=DocumentStatus.active, qr_code_path="qr", created_by=admin.id, stamped_pdf_key="x.pdf",
    )
    student = Student(
        institution_id=inst.id, student_number="P-1", full_name="Private Person", national_id="1199880012345678",
        date_of_birth=datetime(2000, 1, 2).date(), email="private@example.com", phone="+250788000111", created_by=admin.id,
    )
    db.add_all([doc, student])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        yield {"db": db, "inst": inst, "admin": admin, "registrar": registrar, "auditor": auditor, "doc": doc, "student": student}
    finally:
        app.dependency_overrides.clear()


def _as(user) -> TestClient:
    app.dependency_overrides[deps.get_current_user] = lambda: user
    return TestClient(app)


def _entries(db, action):
    return db.query(AuditLog).filter(AuditLog.action == action).all()


# -- Exports and downloads leave a trail ------------------------------------------------------------------------

def test_exporting_documents_is_audited(world):
    response = _as(world["admin"]).get("/api/v1/documents/export")
    assert response.status_code == 200
    (entry,) = _entries(world["db"], "export.documents")
    assert entry.actor_user_id == world["admin"].id
    assert '"rows":1' in entry.metadata_json
    assert [row for row in world["db"].new if isinstance(row, AuditLog)] == []


def test_exporting_verification_logs_and_audit_logs_is_audited(world):
    client = _as(world["admin"])
    assert client.get("/api/v1/documents/verifications/export").status_code == 200
    assert client.get("/api/v1/documents/audit-logs/export").status_code == 200
    assert len(_entries(world["db"], "export.verifications")) == 1
    assert len(_entries(world["db"], "export.audit_logs")) == 1


def test_downloading_a_stamped_pdf_is_audited(world, monkeypatch):
    from app.services import artifact_access

    monkeypatch.setattr(artifact_access, "check_pdf_access", lambda *a, **k: b"%PDF-1.4 test")
    response = _as(world["registrar"]).get(f"/api/v1/documents/{world['doc'].public_document_id}/download")
    assert response.status_code == 200
    (entry,) = _entries(world["db"], "document.pdf_downloaded")
    assert entry.target_id == world["doc"].public_document_id and entry.actor_user_id == world["registrar"].id


def test_bulk_downloads_are_audited_with_the_count(world, monkeypatch):
    from app.services import bulk_download

    monkeypatch.setattr(bulk_download, "collect_stamped_pdfs", lambda *a, **k: [object()])
    monkeypatch.setattr(bulk_download, "build_zip_file", lambda collected: (io.BytesIO(b"zip"), 3))
    monkeypatch.setattr(bulk_download, "build_print_pdf", lambda collected: b"%PDF")
    monkeypatch.setattr(bulk_download, "print_file_name", lambda collected, name: name)
    monkeypatch.setattr(bulk_download, "response_headers", lambda collected, name: {"Content-Disposition": f'attachment; filename="{name}"'})
    client = _as(world["admin"])
    ids = {"public_document_ids": [world["doc"].public_document_id]}
    assert client.post("/api/v1/documents/bulk/download-stamped-zip", json=ids).status_code == 200
    assert client.post("/api/v1/documents/bulk/download-print-pdf", json=ids).status_code == 200
    zip_entry, print_entry = _entries(world["db"], "document.bulk_download_zip")[0], _entries(world["db"], "document.bulk_download_print")[0]
    assert '"documents":1' in zip_entry.metadata_json and '"documents":1' in print_entry.metadata_json


def test_batch_downloads_are_audited(world, monkeypatch):
    db, admin = world["db"], world["admin"]
    batch = CertificateBatch(
        institution_id=world["inst"].id, created_by=admin.id, name="Batch", default_document_type="DEG",
        default_issue_year=2026, expires_at=NOW + timedelta(days=7),
    )
    db.add(batch)
    db.flush()
    monkeypatch.setattr(batch_endpoints, "_batch_documents", lambda *a, **k: [world["doc"]])
    monkeypatch.setattr(batch_endpoints, "collect_stamped_pdfs", lambda *a, **k: [object()])
    monkeypatch.setattr(batch_endpoints, "build_zip_file", lambda collected: (io.BytesIO(b"zip"), 3))
    monkeypatch.setattr(batch_endpoints, "build_print_pdf", lambda collected: b"%PDF")
    monkeypatch.setattr(batch_endpoints, "print_file_name", lambda collected, name: name)
    monkeypatch.setattr(batch_endpoints, "response_headers", lambda collected, name: {"Content-Disposition": f'attachment; filename="{name}"'})
    client = _as(admin)
    assert client.get(f"/api/v1/batches/{batch.id}/download-zip").status_code == 200
    assert client.get(f"/api/v1/batches/{batch.id}/download-print").status_code == 200
    assert len(_entries(db, "batch.download_zip")) == 1 and len(_entries(db, "batch.download_print")) == 1


# -- Changing a student's email is the one change that can hand someone else their documents ----------------

def _put_body(**override):
    body = {
        "student_number": "P-1", "full_name": "Private Person", "national_id": "1199880012345678",
        "date_of_birth": "2000-01-02", "email": "private@example.com", "phone": "+250788000111",
        "program": "Science", "department": "Science", "level": "Year 2", "enrollment_year": 2022, "graduation_year": 2026,
    }
    body.update(override)
    return body


def test_changing_a_students_email_records_old_and_new_and_warns_the_old_address(world):
    response = _as(world["registrar"]).put(
        f"/api/v1/students/{world['student'].id}", json=_put_body(email="someone.else@example.com"),
    )
    assert response.status_code == 200, response.text
    (entry,) = _entries(world["db"], "student.email_changed")
    assert "private@example.com" in entry.metadata_json and "someone.else@example.com" in entry.metadata_json
    from app.models.outbox import EmailOutbox

    notices = world["db"].query(EmailOutbox).filter(EmailOutbox.recipient == "private@example.com").all()
    assert notices and "someone.else@example.com" not in notices[0].body  # the new address is not exposed to the old one


def test_an_unchanged_email_adds_no_email_audit_entry(world):
    assert _as(world["registrar"]).put(f"/api/v1/students/{world['student'].id}", json=_put_body(full_name="Private P.")).status_code == 200
    assert _entries(world["db"], "student.email_changed") == []


# -- The read-only auditor does not see national ids, birth dates or phone numbers ------------------------------

def test_the_auditor_sees_a_student_without_the_sensitive_fields(world):
    detail = _as(world["auditor"]).get(f"/api/v1/students/{world['student'].id}").json()["data"]
    assert detail["full_name"] == "Private Person" and detail["student_number"] == "P-1"
    assert detail["national_id"] is None and detail["date_of_birth"] is None and detail["phone"] is None


def test_staff_who_manage_students_still_see_everything(world):
    for user in (world["admin"], world["registrar"]):
        detail = _as(user).get(f"/api/v1/students/{world['student'].id}").json()["data"]
        assert detail["national_id"] == "1199880012345678" and detail["phone"] == "+250788000111" and detail["date_of_birth"] == "2000-01-02"


def test_the_auditor_workspace_view_is_masked_too(world):
    body = _as(world["auditor"]).get(f"/api/v1/students/{world['student'].id}/workspace").json()["data"]
    assert "1199880012345678" not in str(body) and "+250788000111" not in str(body)


# -- The PDF link on a student's profile points at a route that exists ------------------------------------------

def test_the_student_profile_pdf_link_uses_the_real_download_route(world):
    world["doc"].student_id = world["student"].id
    world["db"].flush()
    body = _as(world["admin"]).get(f"/api/v1/students/{world['student'].id}/workspace").json()["data"]
    (issued,) = body["issued_documents"]
    assert issued["pdf_url"] == f"/api/v1/documents/{world['doc'].public_document_id}/download"
    assert "/assets/stamped/" not in issued["pdf_url"]  # that path is deliberately not served
