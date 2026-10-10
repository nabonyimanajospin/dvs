"""HTTP proof for batch create, recipient conflicts, file reading, and expiry.

Uses a private SQLite database. It does not use the shared db fixture.
"""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import UUID, uuid4

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.api.deps import get_current_user
from app.api.v1.endpoints import batches as batch_routes
from app.core.database import Base, get_db
from app.core.exceptions import http_exception_handler
from app.models.certificate_batch import BatchFile, CertificateBatch
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User
from app.services.batch_service import expire_due_batches, recover_interrupted_batches


def _pdf(marker: bytes) -> bytes:
    return b"%PDF-1.4\n" + marker + b"\n%%EOF\n"


class _MemoryStorage:
    def __init__(self):
        self.data: dict[str, bytes] = {}

    def save(self, key, data):
        self.data[key] = bytes(data)

    def read(self, key):
        return self.data[key]

    def delete(self, key):
        self.data.pop(key, None)

    def exists(self, key):
        return key in self.data


def _extract(blobs, on_tick=None):
    found = []
    for blob in blobs:
        if on_tick:
            on_tick()
        if b"MARKER-JEAN" in blob:
            found.append({"ok": True, "pages": 1, "text": "Jean\nClaude Niyonzima", "text_status": "readable"})
        elif b"MARKER-ORDER" in blob:
            found.append({"ok": True, "pages": 1, "text": "Niyonzima Jean Claude", "text_status": "readable"})
        elif b"MARKER-BLANK" in blob:
            found.append({"ok": True, "pages": 1, "text": "", "text_status": "no_text"})
        elif b"MARKER-ALINE" in blob:
            found.append({"ok": True, "pages": 1, "text": "Aline Uwase", "text_status": "readable"})
        else:
            found.append({"ok": False, "pages": 0, "text": "", "text_status": "unreadable"})
    return found


def test_saved_batch_http_flow(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    # Postgres keeps this unique only for the primary admin. SQLite applies it to every user.
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP INDEX IF EXISTS uq_users_one_primary_admin_per_institution")
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    memory = _MemoryStorage()
    monkeypatch.setattr("app.services.batch_service.storage", lambda: memory)
    monkeypatch.setattr("app.services.batch_service.extract_pdf_batch", _extract)
    monkeypatch.setattr("app.core.database.SessionLocal", Session)

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    db = Session()
    institution = Institution(
        id=uuid4(),
        name="Batch College",
        code="BATC",
        official_email="office@batch.test",
        status=InstitutionStatus.approved,
        terms_agreed_at=now,
        retired_public_keys=[],
    )
    other = Institution(
        id=uuid4(),
        name="Other College",
        code="OTHC",
        official_email="office@other.test",
        status=InstitutionStatus.approved,
        terms_agreed_at=now,
        retired_public_keys=[],
    )
    user = User(
        id=uuid4(),
        institution_id=institution.id,
        role=UserRole.institution_admin,
        email="admin@batch.test",
        password_hash="x",
        is_active=True,
        must_change_password=False,
        password_changed_at=now,
    )
    outsider = User(
        id=uuid4(),
        institution_id=other.id,
        role=UserRole.institution_admin,
        email="admin@other.test",
        password_hash="x",
        is_active=True,
        must_change_password=False,
        password_changed_at=now,
    )
    auditor = User(
        id=uuid4(),
        institution_id=institution.id,
        role=UserRole.auditor,
        email="audit@batch.test",
        password_hash="x",
        is_active=True,
        must_change_password=False,
        password_changed_at=now,
    )
    registrar = User(
        id=uuid4(),
        institution_id=institution.id,
        role=UserRole.registrar,
        email="registrar@batch.test",
        password_hash="x",
        is_active=True,
        must_change_password=False,
        password_changed_at=now,
    )
    user.institution = institution
    outsider.institution = other
    auditor.institution = institution
    registrar.institution = institution
    db.add_all([institution, other, user, outsider, auditor, registrar])
    db.flush()
    db.add_all(
        [
            Student(
                id=uuid4(),
                institution_id=institution.id,
                student_number="STU-0001",
                full_name="Aline Uwase",
                email="aline@example.test",
                department="ICT",
                created_by=user.id,
            ),
            Student(
                id=uuid4(),
                institution_id=institution.id,
                student_number="STU-0002",
                full_name="Real Person",
                email="real@example.test",
                department="ICT",
                created_by=user.id,
            ),
        ]
    )
    db.commit()
    students_before = db.query(Student).count()
    holder = {"user": user}

    def override_db():
        session = Session()
        try:
            yield session
        finally:
            session.close()

    def override_user():
        return holder["user"]

    app = FastAPI()
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.include_router(batch_routes.router, prefix="/api/v1/batches")
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_user] = override_user
    client = TestClient(app)

    created = client.post(
        "/api/v1/batches",
        json={
            "name": "June certificates",
            "default_document_type": "CRT",
            "default_department": "Engineering",
            "default_issue_year": now.year,
            "notify_holders": True,
        },
    )
    print("CREATE", created.status_code, created.text)
    assert created.status_code == 200
    body = created.json()["data"]
    batch_id = body["id"]
    assert body["field_sources"]["department"].startswith("recipient column")
    assert body["will_email"] == 0

    csv_text = (
        "full_name,student_number,email,department,grade_class,issue_year\n"
        f"Aline Uwase,STU-0001,aline@example.test,ICT,Year 2,{now.year}\n"
        "Wrong Person,STU-0002,wrong@example.test,ICT,,\n"
        "Jean Claude Niyonzima,STU-0008,jean@example.test,,,\n"
    )
    uploaded = client.post(
        f"/api/v1/batches/{batch_id}/recipients",
        data={"expected_version": str(body["version"])},
        files={"file": ("recipients.csv", csv_text.encode(), "text/csv")},
    )
    print("RECIPIENTS", uploaded.status_code, uploaded.text)
    assert uploaded.status_code == 200
    recipient_body = uploaded.json()["data"]
    assert recipient_body["accepted"] == 2
    assert any(problem["code"] == "same_number_different_name" for problem in recipient_body["problems"])
    assert db.query(Student).count() == students_before

    archive = _zip_for_upload()
    files = client.post(
        f"/api/v1/batches/{batch_id}/files",
        data={"expected_version": str(recipient_body["version"])},
        files={"files": ("certificates.zip", archive, "application/zip")},
    )
    print("FILES", files.status_code, files.text)
    assert files.status_code == 202
    file_body = files.json()["data"]
    skipped = {item["filename"]: item["reason"] for item in file_body["skipped"]}
    assert "notes.txt" in skipped
    assert "nested" in skipped["inner.zip"]
    assert any("Same file as" in reason for reason in skipped.values())

    items = client.get(f"/api/v1/batches/{batch_id}/items")
    print("ITEMS", items.status_code, items.text)
    assert items.status_code == 200
    assert "extracted_text" not in items.text
    by_name = {item["filename"]: item for item in items.json()["data"]["items"]}
    assert by_name["jean.pdf"]["reason"] == "Name matches exactly."
    assert by_name["jean.pdf"]["match_tier"] == 2
    assert by_name["jean.pdf"]["department"] == "Engineering"
    assert by_name["aline.pdf"]["reason"] == "Name matches exactly."
    assert by_name["aline.pdf"]["department"] == "ICT"
    assert by_name["aline.pdf"]["grade_class"] == "Year 2"
    assert by_name["order.pdf"]["reason"] == "Same name, different order. Please confirm."
    assert by_name["order.pdf"]["recipient_id"] is None
    assert by_name["blank.pdf"]["reason"] == "No readable text (scanned or flattened)"

    detail = client.get(f"/api/v1/batches/{batch_id}")
    print("DETAIL", detail.status_code, detail.text)
    detail_body = detail.json()["data"]
    from app.services.batch_limits import BATCH_FILE_UPLOADS_PER_HOUR, BATCH_RECIPIENT_UPLOADS_PER_HOUR

    print(
        "RATE_LIMITS",
        f"recipient uploads {BATCH_RECIPIENT_UPLOADS_PER_HOUR}/hour",
        f"file uploads {BATCH_FILE_UPLOADS_PER_HOUR}/hour",
    )
    file_key = f"batch-file:{institution.id}"
    previous_cap = batch_routes._file_uploads._max_requests
    batch_routes._file_uploads._max_requests = len(batch_routes._file_uploads._bucket[file_key])
    limited = client.post(
        f"/api/v1/batches/{batch_id}/files",
        data={"expected_version": str(detail_body["version"])},
        files={"files": ("extra.pdf", _pdf(b"MARKER-BLANK"), "application/pdf")},
    )
    print("RATE", limited.status_code, limited.text)
    batch_routes._file_uploads._max_requests = previous_cap
    assert limited.status_code == 429

    holder["user"] = auditor
    auditor_write = client.post(
        "/api/v1/batches",
        json={"name": "Auditor try", "default_document_type": "CRT", "default_issue_year": now.year},
    )
    auditor_read = client.get(f"/api/v1/batches/{batch_id}")
    print("AUDITOR", auditor_write.status_code, auditor_write.text, auditor_read.status_code)
    assert auditor_write.status_code == 403
    assert auditor_read.status_code == 200
    holder["user"] = registrar
    registrar_write = client.post(
        "/api/v1/batches",
        json={"name": "Registrar batch", "default_document_type": "CRT", "default_issue_year": now.year},
    )
    print("REGISTRAR", registrar_write.status_code, registrar_write.text)
    assert registrar_write.status_code == 200
    holder["user"] = user

    assert detail_body["holders_with_email"] == 2
    assert detail_body["will_email"] == 2
    assert detail_body["conflict_count"] == 1

    toggled = client.patch(
        f"/api/v1/batches/{batch_id}",
        json={"expected_version": detail_body["version"], "notify_holders": False},
    )
    print("TOGGLE", toggled.status_code, toggled.text)
    assert toggled.status_code == 200
    assert toggled.json()["data"]["will_email"] == 0
    assert toggled.json()["data"]["holders_with_email"] == 2

    preview = client.get(f"/api/v1/batches/{batch_id}/files/{by_name['jean.pdf']['file_id']}")
    print("PREVIEW", preview.status_code, preview.content[:20])
    assert preview.status_code == 200
    assert preview.content.startswith(b"%PDF")

    holder["user"] = outsider
    hidden = client.get(f"/api/v1/batches/{batch_id}")
    print("OTHER", hidden.status_code, hidden.text)
    assert hidden.status_code == 404
    hidden_file = client.get(f"/api/v1/batches/{batch_id}/files/{by_name['jean.pdf']['file_id']}")
    assert hidden_file.status_code == 404
    holder["user"] = user

    live = Session()
    row = live.get(CertificateBatch, UUID(batch_id))
    row.status = "analyzing"
    row.heartbeat_at = datetime.now(timezone.utc).replace(tzinfo=None)
    live.commit()
    assert recover_interrupted_batches(live) == 0
    live.refresh(row)
    assert row.status == "analyzing"
    row.heartbeat_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=10)
    live.commit()
    assert recover_interrupted_batches(live) == 1
    live.refresh(row)
    assert row.status == "needs_attention"
    live.close()

    order_item_id = by_name["order.pdf"]["id"]
    update_res = client.patch(
        f"/api/v1/batches/{batch_id}/items/{order_item_id}",
        json={"match_status": "excluded"},
    )
    assert update_res.status_code == 200
    assert update_res.json()["data"]["item"]["match_status"] == "excluded"

    cancelled = client.post(f"/api/v1/batches/{batch_id}/cancel")
    print("CANCEL", cancelled.status_code, cancelled.text)
    assert cancelled.status_code == 200
    assert cancelled.json()["data"]["status"] == "cancelled"
    from app.models.logs import AuditLog

    audit_session = Session()
    wanted = ("batch.create", "batch.recipients_uploaded", "batch.files_uploaded", "batch.cancelled")
    seen = set()
    for row in audit_session.query(AuditLog).filter(AuditLog.target_id == batch_id).order_by(AuditLog.id).all():
        if row.action in wanted and row.action not in seen:
            seen.add(row.action)
            print(
                "AUDIT",
                row.action,
                row.actor_role,
                row.target_type,
                row.target_id,
                row.metadata_json,
                row.chain_hash,
            )
    audit_session.close()
    assert seen == set(wanted)
    assert memory.data == {}
    check = Session()
    stored = check.query(BatchFile).filter(BatchFile.batch_id == UUID(batch_id)).all()
    assert stored
    assert all(row.extracted_text is None and row.storage_key is None for row in stored)
    check.close()

    expiring = Session()
    draft = CertificateBatch(
        id=uuid4(),
        institution_id=institution.id,
        created_by=user.id,
        name="Old draft",
        status="draft",
        version=1,
        default_document_type="CRT",
        default_evidence_type="full_transcript",
        default_department="Engineering",
        default_issue_year=now.year,
        notify_holders=True,
        expires_at=now - timedelta(days=1),
        upload_notices=[],
        created_at=now,
        updated_at=now,
    )
    expiring.add(draft)
    expiring.flush()
    old_file = BatchFile(
        id=uuid4(),
        batch_id=draft.id,
        institution_id=institution.id,
        original_filename="old.pdf",
        storage_key=f"batches/{institution.id}/{draft.id}/old.pdf",
        sha256="a" * 64,
        size_bytes=8,
        text_status="readable",
        extracted_text="Jean Claude Niyonzima",
        already_registered=False,
        created_at=now,
    )
    memory.save(old_file.storage_key, b"%PDF-old")
    expiring.add(old_file)
    expiring.commit()
    assert expire_due_batches(expiring) == 1
    expiring.refresh(draft)
    expiring.refresh(old_file)
    assert draft.status == "expired"
    assert old_file.extracted_text is None
    assert old_file.storage_key is None
    assert memory.data == {}
    expiring.close()
    db.close()


def _zip_for_upload() -> bytes:
    import io
    import zipfile

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("jean.pdf", _pdf(b"MARKER-JEAN"))
        archive.writestr("jean-copy.pdf", _pdf(b"MARKER-JEAN"))
        archive.writestr("aline.pdf", _pdf(b"MARKER-ALINE"))
        archive.writestr("order.pdf", _pdf(b"MARKER-ORDER"))
        archive.writestr("blank.pdf", _pdf(b"MARKER-BLANK"))
        archive.writestr("notes.txt", b"not a certificate")
        archive.writestr("__MACOSX/._jean.pdf", b"junk")
        archive.writestr("inner.zip", b"PK\x03\x04nested")
    return buffer.getvalue()


def test_batch_registration_endpoint():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    from app.services.billing_service import seed_subscription_plans
    seed_subscription_plans(db)
    institution = Institution(
        id=uuid4(),
        name="Test Institution",
        code="INST-REG",
        official_email="office@test.test",
        status=InstitutionStatus.approved,
        terms_agreed_at=datetime.now(timezone.utc).replace(tzinfo=None),
        retired_public_keys=[],
    )
    user = User(
        id=uuid4(),
        institution_id=institution.id,
        email="admin@inst.test",
        password_hash="x",
        role=UserRole.institution_admin,
        is_active=True,
        must_change_password=False,
    )
    db.add(institution)
    db.add(user)
    db.commit()

    memory = _MemoryStorage()
    app = FastAPI()
    app.include_router(batch_routes.router, prefix="/api/v1/batches")
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db

    client = TestClient(app)

    batch = CertificateBatch(
        id=uuid4(),
        institution_id=institution.id,
        created_by=user.id,
        name="Register Batch",
        status="ready",
        version=1,
        default_document_type="CRT",
        default_evidence_type="full_transcript",
        default_department="CS",
        default_issue_year=2026,
        notify_holders=False,
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=7),
        upload_notices=[],
        created_at=datetime.now(timezone.utc).replace(tzinfo=None),
        updated_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add(batch)
    db.commit()

    from app.models.certificate_batch import BatchRecipient, BatchItem

    recip = BatchRecipient(
        id=uuid4(),
        batch_id=batch.id,
        institution_id=institution.id,
        full_name="Alice Smith",
        normalized_name="alice smith",
        student_number="STU-001",
        email="alice@test.test",
        created_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    bfile = BatchFile(
        id=uuid4(),
        batch_id=batch.id,
        institution_id=institution.id,
        original_filename="alice.pdf",
        storage_key=f"batches/{institution.id}/{batch.id}/alice.pdf",
        sha256="b" * 64,
        size_bytes=100,
        text_status="readable",
        created_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    memory.save(bfile.storage_key, _pdf(b"ALICE"))
    item = BatchItem(
        id=uuid4(),
        batch_id=batch.id,
        institution_id=institution.id,
        file_id=bfile.id,
        recipient_id=recip.id,
        document_type="CRT",
        evidence_type="full_transcript",
        department="CS",
        issue_year=2026,
        match_status="confirmed",
        reason="Manual",
        created_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add_all([recip, bfile, item])
    db.commit()

    with patch("app.services.batch_service.storage", return_value=memory), \
         patch("app.services.batch_service.register_bulk_documents") as mock_reg:
        mock_reg.return_value = {
            "total": 1,
            "registered_count": 1,
            "failed_count": 0,
            "registered": [{"row": 1, "id": str(uuid4()), "public_document_id": "DOC-100"}],
            "failed": [],
        }
        res = client.post(f"/api/v1/batches/{batch.id}/register", json={"terms_agreed": True})
        assert res.status_code == 200
        # The batch was saved with "do not email holders": registration must pass that on.
        assert mock_reg.call_args.kwargs["notify_holders"] is False
        data = res.json()["data"]
        assert data["registered_count"] == 1
        db.refresh(batch)
        assert batch.status == "completed"

    db.close()


def _blank_pdf() -> bytes:
    import io as _io
    import pypdf as _pypdf

    writer = _pypdf.PdfWriter()
    writer.add_blank_page(width=612, height=792)
    out = _io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _stamp_client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    institution = Institution(
        id=uuid4(), name="Stamp Institution", code="INST-STAMP", official_email="office@stamp.test",
        status=InstitutionStatus.approved, terms_agreed_at=datetime.now(timezone.utc).replace(tzinfo=None),
        retired_public_keys=[],
    )
    user = User(
        id=uuid4(), institution_id=institution.id, email="admin@stamp.test", password_hash="x",
        role=UserRole.institution_admin, is_active=True, must_change_password=False,
    )
    db.add_all([institution, user])
    db.commit()
    app = FastAPI()
    app.include_router(batch_routes.router, prefix="/api/v1/batches")
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_db] = lambda: db
    return TestClient(app)


def test_stamp_preview_returns_the_document_with_a_simulated_stamp():
    import io as _io
    import pypdf as _pypdf

    client = _stamp_client()
    with patch.object(batch_routes, "assert_batch_allowed"), \
         patch.object(batch_routes, "require_batch", return_value=object()), \
         patch.object(batch_routes, "read_batch_file", return_value=("cert.pdf", _blank_pdf())):
        res = client.get(f"/api/v1/batches/{uuid4()}/files/{uuid4()}/stamp-preview", params={"position": "top_right"})
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/pdf"
    assert res.headers["cache-control"] == "no-store"
    text = _pypdf.PdfReader(_io.BytesIO(res.content)).pages[0].extract_text()
    assert "SIMULATION" in text and "DVS VERIFIED" not in text


def test_stamp_preview_rejects_an_unknown_corner():
    client = _stamp_client()
    with patch.object(batch_routes, "assert_batch_allowed"):
        res = client.get(f"/api/v1/batches/{uuid4()}/files/{uuid4()}/stamp-preview", params={"position": "middle"})
    assert res.status_code == 400


def test_stamp_preview_of_an_unreadable_file_is_a_clear_error():
    client = _stamp_client()
    with patch.object(batch_routes, "assert_batch_allowed"), \
         patch.object(batch_routes, "require_batch", return_value=object()), \
         patch.object(batch_routes, "read_batch_file", return_value=("bad.pdf", b"not a pdf")):
        res = client.get(f"/api/v1/batches/{uuid4()}/files/{uuid4()}/stamp-preview")
    assert res.status_code == 422


def test_register_rejects_an_unknown_corner_instead_of_guessing():
    client = _stamp_client()
    res = client.post(f"/api/v1/batches/{uuid4()}/register", json={"terms_agreed": True, "qr_position": "middle"})
    assert res.status_code == 422
