"""
Integration Test Suite — PostgreSQL & End-to-End Database Lifecycle.
Verifies complete database lifecycle, outbox queueing, document verification, and audit trail integrity under live/test database sessions.
"""
import pytest
import uuid
from datetime import datetime, timezone
from fastapi.testclient import TestClient

from app.core.database import get_db as get_core_db
from app.api.deps import get_db as get_deps_db
from app.main import app
from app.models.institution import Institution, InstitutionStatus
from app.models.student import Student
from app.models.document import Document
from app.models.enums import DocumentStatus, UserRole
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services.outbox_service import queue_transactional_email, process_pending_outbox_emails
from app.api.deps import get_db as get_deps_db

client = TestClient(app)


def test_postgres_integration_health_and_docs_contracts():
    """Verify live system health endpoints and OpenAPI documentation route contracts."""
    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] in ["ok", "healthy"]

    res_docs = client.get("/docs")
    assert res_docs.status_code == 200
    assert "swagger" in res_docs.text.lower() or "openapi" in res_docs.text.lower() or "html" in res_docs.text.lower()


def test_postgres_integration_outbox_queue_dispatch_lifecycle(db, monkeypatch):
    """Verify transactional outbox queuing, persistence, and worker processing."""
    recipient_email = f"int.postgres.{uuid.uuid4().hex[:6]}@example.com"
    
    queue_transactional_email(
        db=db,
        recipient=recipient_email,
        subject="PostgreSQL Integration Test Email",
        body="Verifying outbox queueing under live DB transaction.",
    )
    db.commit()

    pending = db.query(EmailOutbox).filter(EmailOutbox.recipient == recipient_email).first()
    assert pending is not None
    assert pending.status == "pending"

    monkeypatch.setattr("app.services.outbox_service._send_email", lambda **_: True)  # a mail server that accepts it
    processed_count = process_pending_outbox_emails(db=db, limit=5)
    assert processed_count >= 1

    db.refresh(pending)
    assert pending.status == "sent"
    assert pending.sent_at is not None


def test_postgres_integration_credential_issuance_and_verification_flow(db):
    """Verify full end-to-end flow: institution creation -> student -> credential -> public verify."""
    app.dependency_overrides[get_core_db] = lambda: db
    app.dependency_overrides[get_deps_db] = lambda: db
    try:
        inst_code = f"INT{uuid.uuid4().hex[:4].upper()}"
        inst = Institution(
            name=f"Integration University {inst_code}",
            code=inst_code,
            official_email=f"admin@{inst_code.lower()}.ac.rw",
            status=InstitutionStatus.approved,
            has_students=True,
            has_courses=True,
            allow_public_pdf=True,
        )
        db.add(inst)
        db.flush()

        from app.services.signing import ensure_institution_signing_keys, sign_document_for_institution
        ensure_institution_signing_keys(db, inst)

        admin = User(
            email=f"admin@{inst_code.lower()}.ac.rw",
            password_hash="hashed_pw_test",
            role=UserRole.institution_admin,
            institution_id=inst.id,
            is_active=True,
        )
        db.add(admin)
        db.flush()

        student = Student(
            institution_id=inst.id,
            student_number=f"2026-{inst_code}-101",
            full_name="Jean Integration",
            email=f"jean.{inst_code.lower()}@student.ac.rw",
            created_by=admin.id,
        )
        db.add(student)
        db.flush()

        pub_doc_id = f"{inst_code}-DEG-2026-{uuid.uuid4().hex[:6].upper()}"
        import hashlib
        from app.services.storage import storage
        pdf_bytes = b"%PDF-1.4 integration test document content"
        file_sha = hashlib.sha256(pdf_bytes).hexdigest()
        from app.services.evidence_metadata import metadata_canonical_hash
        meta_sha = metadata_canonical_hash({})
        file_key = f"stamped/{pub_doc_id}.pdf"
        storage().save(file_key, pdf_bytes)

        sig = sign_document_for_institution(
            db=db,
            institution=inst,
            public_document_id=pub_doc_id,
            holder_name="Jean Integration",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            file_sha256=file_sha,
            metadata_hash=meta_sha,
        )

        doc = Document(
            public_document_id=pub_doc_id,
            institution_id=inst.id,
            holder_name="Jean Integration",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            status=DocumentStatus.active,
            qr_code_path=f"/assets/qr/{pub_doc_id}.png",
            file_object_key=file_key,
            stamped_pdf_key=file_key,
            file_sha256=file_sha,
            stamped_file_sha256=file_sha,
            signature=sig,
            created_by=admin.id,
            student_id=student.id,
        )
        db.add(doc)
        db.commit()

        # Perform public verification endpoint lookup
        res_verify = client.get(f"/api/v1/verification/{pub_doc_id}")
        assert res_verify.status_code == 200
        payload = res_verify.json()
        data = payload["data"]
        assert data["status"] == "VERIFIED"
        assert data["institution_name"] == inst.name
        assert data["holder_name"].startswith("J")
    finally:
        app.dependency_overrides.clear()
