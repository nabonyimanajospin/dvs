"""Tenant isolation: institution A can never reach institution B's records.

Every institution-scoped route that takes an ID is called as an admin of institution A,
using IDs of real rows that belong to institution B. Each must answer 404, the same as for
an ID that does not exist, so A cannot even learn that B's record exists.

A completeness test fails when a new ID-bearing route is added without being listed here
(or exempted with a reason), so isolation cannot be forgotten for new endpoints.
"""
import re
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.api.v1.endpoints import templates as templates_endpoints
from app.main import app
from app.models.academic_record import AcademicRecord
from app.models.certificate_batch import BatchFile, BatchItem, CertificateBatch
from app.models.document import Document
from app.models.document_template import DocumentTemplate
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.report_schedule import ReportSchedule
from app.models.role_delegation import RoleDelegation
from app.models.student import Student
from app.models.support import SupportMessage
from app.models.template_generation_job import TemplateGenerationJob
from app.models.user import User

PDF = ("a.pdf", b"%PDF-1.4\n%%EOF", "application/pdf")
NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _institution(code: str) -> Institution:
    return Institution(
        name=f"Institution {code}",
        code=code,
        official_email=f"{code.lower()}@tenant.test",
        status=InstitutionStatus.approved,
        terms_agreed_at=NOW,
    )


def _user(inst: Institution, role: UserRole, tag: str) -> User:
    return User(
        email=f"{tag}-{uuid.uuid4().hex[:6]}@tenant.test",
        password_hash="x",
        role=role,
        institution_id=inst.id,
        password_changed_at=NOW,
    )


@pytest.fixture
def world(db):
    """Institution A (the caller) and institution B (owner of every target row)."""
    a, b = _institution("TNA"), _institution("TNB")
    db.add_all([a, b])
    db.flush()
    admin_a = _user(a, UserRole.institution_admin, "admin-a")
    admin_a.is_primary_admin = True  # delegation routes are primary-admin only
    admin_b = _user(b, UserRole.institution_admin, "admin-b")
    staff_b = _user(b, UserRole.registrar, "staff-b")
    db.add_all([admin_a, admin_b, staff_b])
    db.flush()

    student = Student(institution_id=b.id, student_number="B-1", full_name="Bea Student", created_by=admin_b.id)
    db.add(student)
    db.flush()
    record = AcademicRecord(student_id=student.id, institution_id=b.id, course_name="Maths", created_by=admin_b.id)
    document = Document(
        public_document_id=f"B-DOC-{uuid.uuid4().hex[:8]}",
        institution_id=b.id,
        holder_name="Bea Student",
        document_type="DEG",
        department="Science",
        issue_year=2026,
        status=DocumentStatus.pending_approval,
        qr_code_path="pending",
        file_object_key="b/source.pdf",
        created_by=admin_b.id,
        student_id=student.id,
    )
    template = DocumentTemplate(institution_id=b.id, name="B template", template_file_url="b/t.pdf", fields=[])
    db.add_all([record, document, template])
    db.flush()
    job = TemplateGenerationJob(institution_id=b.id, template_id=template.id, actor_user_id=admin_b.id)
    batch = CertificateBatch(
        institution_id=b.id, created_by=admin_b.id, name="B batch", default_document_type="DEG",
        default_issue_year=2026, expires_at=NOW + timedelta(days=7),
    )
    db.add_all([job, batch])
    db.flush()
    batch_file = BatchFile(batch_id=batch.id, institution_id=b.id, original_filename="b.pdf", sha256="0" * 64, size_bytes=1)
    db.add(batch_file)
    db.flush()
    item = BatchItem(
        batch_id=batch.id, institution_id=b.id, file_id=batch_file.id, document_type="DEG",
        issue_year=2026, match_status="needs_person", reason="x",
    )
    message = SupportMessage(institution_id=b.id, sender_user_id=admin_b.id, subject="s", body="b")
    delegation = RoleDelegation(
        institution_id=b.id, grantor_user_id=admin_b.id, grantee_user_id=staff_b.id, expires_at=NOW + timedelta(days=1),
    )
    schedule = ReportSchedule(institution_id=b.id, created_by=admin_b.id, frequency="weekly", recipients=["board@tenant.test"], next_run_at=NOW + timedelta(days=1))
    db.add_all([item, message, delegation, schedule])
    db.flush()

    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin_a
    # Entitlement is a billing question, not a tenancy one: let A reach the template routes.
    app.dependency_overrides[templates_endpoints.require_template_entitlement] = lambda: admin_a
    try:
        yield {
            "doc": document.public_document_id, "student": student.id, "record": record.id,
            "template": template.id, "job": job.id, "batch": batch.id, "file": batch_file.id,
            "item": item.id, "message": message.id, "delegation": delegation.id,
            "user": staff_b.id, "admin_b": admin_b.id, "schedule": schedule.id,
        }
    finally:
        app.dependency_overrides.clear()


# (method, path template, request kwargs). Placeholders are filled from `world`.
ROUTES = [
    ("GET", "/batches/{batch}", {}),
    ("PATCH", "/batches/{batch}", {"json": {"name": "hijack"}}),
    ("POST", "/batches/{batch}/cancel", {}),
    ("GET", "/batches/{batch}/download-zip", {}),
    ("GET", "/batches/{batch}/download-print", {}),
    ("POST", "/batches/{batch}/files", {"files": [("files", PDF)]}),
    ("GET", "/batches/{batch}/files/{file}", {}),
    ("GET", "/batches/{batch}/files/{file}/stamp-preview", {}),
    ("GET", "/batches/{batch}/items", {}),
    ("PATCH", "/batches/{batch}/items/{item}", {"json": {"issue_year": 2000}}),
    ("POST", "/batches/{batch}/recipients", {"data": {"student_ids": ""}}),
    ("POST", "/batches/{batch}/register", {"json": {}}),
    ("POST", "/documents/{doc}/approve", {}),
    ("GET", "/documents/{doc}/download", {}),
    ("GET", "/documents/{doc}/history", {}),
    ("GET", "/documents/{doc}/qr", {}),
    ("POST", "/documents/{doc}/qr/regenerate", {}),
    ("PATCH", "/report-schedules/{schedule}", {"json": {"active": False}}),
    ("DELETE", "/report-schedules/{schedule}", {}),
    ("POST", "/report-schedules/{schedule}/send-now", {}),
    ("POST", "/documents/{doc}/reissue", {"data": {"reason": "typo"}}),
    ("POST", "/documents/{doc}/revoke", {"data": {"reason": "test"}}),
    ("POST", "/documents/{doc}/revoke-decision", {"json": {"decision": "decline"}}),
    ("POST", "/documents/{doc}/reject", {"data": {"reason": "not mine"}}),
    ("POST", "/documents/{doc}/holder-access", {"json": {"create_pin": True}}),
    ("POST", "/documents/{doc}/dispute-decision", {"json": {"decision": "reinstate"}}),
    ("POST", "/documents/{doc}/source-file", {"files": {"source_file": PDF}}),
    ("PATCH", "/documents/{doc}/student", {"json": {"student_id": None}}),
    ("PATCH", "/institutions/support/messages/{message}/replies/read", {}),
    ("POST", "/institutions/users/delegations/{delegation}/revoke", {}),
    ("POST", "/institutions/users/{user}/reset-password", {}),
    ("PATCH", "/institutions/users/{user}/role", {"json": {"role": "auditor"}}),
    ("POST", "/institutions/users/{user}/soft-delete", {}),
    ("POST", "/institutions/users/{user}/toggle", {}),
    ("GET", "/students/{student}", {}),
    ("PUT", "/students/{student}", {"json": {"student_number": "X-1", "full_name": "Hijacked Name"}}),
    ("POST", "/students/{student}/email", {"json": {"email": "hijack@example.com"}}),
    ("GET", "/students/{student}/records", {}),
    ("POST", "/students/{student}/records", {"json": {"course_name": "Injected"}}),
    ("POST", "/students/{student}/records/bulk", {"json": [{"course_name": "Injected"}]}),
    ("DELETE", "/students/{student}/records/{record}", {}),
    ("GET", "/students/{student}/workspace", {}),
    ("GET", "/templates/jobs/{job}", {}),
    ("GET", "/templates/{template}", {}),
    ("PUT", "/templates/{template}/fields", {"json": {"fields": []}}),
    ("POST", "/templates/{template}/generate", {"files": {"file": ("d.csv", b"name\nx\n", "text/csv")}}),
]

# ID-bearing routes that are deliberately not institution-scoped, with the reason.
EXEMPT = {
    ("POST", "/api/v1/documents/{}/dispute"): "public by design: a holder disputes a revoked document (rate-limited, proof-unlocked)",
    ("POST", "/api/v1/institutions/request/{}/accreditation-file"): "public by design: an applicant (not yet an institution) attaches one document to their own pending application (rate-limited, unguessable id)",
}

# Routes under these prefixes are not institution-scoped (public, platform-admin or own-session).
NOT_TENANT_SCOPED = ("/api/v1/admin/", "/api/v1/webhooks", "/api/v1/metrics", "/api/v1/student-portal/",
                     "/api/v1/auth/", "/api/v1/verification/")


def _fill(template: str, world: dict) -> str:
    return re.sub(r"\{(\w+)\}", lambda m: str(world[m.group(1)]), template)


@pytest.mark.parametrize("method,path,kwargs", ROUTES, ids=[f"{m} {p}" for m, p, _ in ROUTES])
def test_institution_a_gets_404_for_institution_b_records(world, method, path, kwargs):
    client = TestClient(app, raise_server_exceptions=False)
    response = client.request(method, "/api/v1" + _fill(path, world), **kwargs)
    assert response.status_code == 404, (method, path, response.status_code, response.text[:300])


def test_every_id_bearing_route_is_in_the_matrix():
    def shape(path: str) -> str:
        return re.sub(r"\{[^}]+\}", "{}", path)

    listed = {(m, shape("/api/v1" + p)) for m, p, _ in ROUTES} | set(EXEMPT)
    found = set()
    for path, operations in app.openapi()["paths"].items():
        if "{" not in path or path.startswith(NOT_TENANT_SCOPED):
            continue
        for method in operations:
            found.add((method.upper(), shape(path)))
    missing = sorted(found - listed)
    stale = sorted(listed - found)
    assert not missing, f"ID-bearing routes with no cross-tenant test (add to ROUTES): {missing}"
    assert not stale, f"ROUTES entries that no longer exist: {stale}"
