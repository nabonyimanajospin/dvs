"""Tests for CSV + ZIP bulk document registration."""

import io
import zipfile
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from sqlalchemy import Column, MetaData, String, Table, create_engine, insert, select
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.services.bulk_document_service import (
    load_pdfs_from_zip,
    parse_bulk_csv,
    register_bulk_documents,
)


def _fake_db():
    """A stand-in database for tests that mock the services. It must be a generator, as FastAPI expects."""
    yield MagicMock()


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _admin_actor():
    inst = SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        status=InstitutionStatus.approved,
        name="Test University",
        has_students=True,
        default_evidence_type="full_transcript",
        allow_public_pdf=True,
        terms_agreed_at=datetime.now(timezone.utc),
        official_email="admin@test.ac.rw",
    )
    return SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=inst,
        must_change_password=False,
        password_changed_at=datetime.now(timezone.utc),
    )


def _pdf_bytes(label: bytes = b"one") -> bytes:
    return b"%PDF-1.4\n" + label + b"\n%%EOF\n"


def _zip_bytes(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data in files.items():
            zf.writestr(name, data)
    return buf.getvalue()


def test_load_pdfs_from_zip_uses_basename():
    raw = _zip_bytes({"folder/DocA.pdf": _pdf_bytes(b"a"), "DocB.pdf": _pdf_bytes(b"b")})
    pdfs = load_pdfs_from_zip(raw)
    assert set(pdfs) == {"doca.pdf", "docb.pdf"}


def test_parse_bulk_csv_requires_pdf_filename():
    csv = "holder_name,document_type,holder_email,qr_position,department,issue_year\nJean,DEG,jean@test.com,bottom_right,CS,2026\n"
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert "pdf_filename" in failed[0]["error"]


def test_parse_bulk_csv_requires_holder_email():
    csv = "holder_name,document_type,qr_position,department,issue_year,pdf_filename\nJean,DEG,bottom_right,CS,2026,jean.pdf\n"
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert "holder_email" in failed[0]["error"]


def test_parse_bulk_csv_requires_qr_position():
    csv = "holder_name,document_type,holder_email,department,issue_year,pdf_filename\nJean,DEG,jean@test.com,CS,2026,jean.pdf\n"
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert "qr_position" in failed[0]["error"]


def test_parse_bulk_csv_ok():
    csv = (
        "holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
        "Jean Pierre,Degree,jean@test.com,bottom_right,Computer Science,2026,jean.pdf\n"
    )
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert failed == []
    assert len(parsed) == 1
    assert parsed[0]["document_type"] == "DEG"
    assert parsed[0]["pdf_key"] == "jean.pdf"
    assert parsed[0]["holder_email"] == "jean@test.com"
    assert parsed[0]["qr_position"] == "bottom_right"


def test_parse_bulk_csv_rejects_header_only_file():
    csv = "holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert failed == [{"row": 0, "error": "CSV file must contain at least one document row"}]


def test_parse_bulk_csv_rejects_duplicate_normalized_headers():
    csv = "holder_name,HOLDER_NAME,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert failed == [{"row": 0, "error": "CSV file contains duplicate column headers"}]


def test_parse_bulk_csv_rejects_rows_with_more_values_than_headers():
    csv = (
        "holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
        "Jean,DEG,jean@test.com,bottom_right,Computer Science,2026,jean.pdf,unexpected\n"
    )
    parsed, failed = parse_bulk_csv(csv, terms_agreed=True)
    assert parsed == []
    assert failed == [{"row": 1, "error": "Row contains more values than the CSV headers"}]


def test_bulk_endpoint_registers_with_zip(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor

    db = MagicMock()
    db.begin_nested.return_value = MagicMock()

    def _db_gen():
        yield db

    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    registered_doc = SimpleNamespace(
        public_document_id="AUCA-DEG-2026-ROW001",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class=None,
        status=SimpleNamespace(value="active"),
        holder_email=None,
        student=None,
    )

    csv = (
        b"holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
        b"Jean Pierre,DEG,jean@test.com,bottom_right,Computer Science,2026,jean.pdf\n"
    )
    zbytes = _zip_bytes({"jean.pdf": _pdf_bytes()})

    with patch(
        "app.services.bulk_document_service.create_document_record",
        return_value=registered_doc,
    ) as create:
        response = client.post(
            "/api/v1/documents/bulk",
            files={
                "csv_file": ("bulk.csv", csv, "text/csv"),
                "pdf_zip": ("docs.zip", zbytes, "application/zip"),
            },
            data={"terms_agreed": "true", "dry_run": "false"},
        )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    assert body["data"]["registered_count"] == 1
    assert body["data"]["failed_count"] == 0
    assert create.call_args.kwargs["source_file"] is not None


def test_bulk_endpoint_missing_pdf_in_zip(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    db = MagicMock()
    db.begin_nested.return_value = MagicMock()

    def _db_gen():
        yield db

    app.dependency_overrides[document_endpoints.get_db] = _db_gen

    csv = (
        b"holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n"
        b"Jean Pierre,DEG,jean@test.com,bottom_right,Computer Science,2026,missing.pdf\n"
    )
    zbytes = _zip_bytes({"other.pdf": _pdf_bytes()})

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": ("bulk.csv", csv, "text/csv"),
            "pdf_zip": ("docs.zip", zbytes, "application/zip"),
        },
        data={"terms_agreed": "true"},
    )
    assert response.status_code == 200
    body = response.json()["data"]
    assert body["registered_count"] == 0
    assert body["failed_count"] == 1
    assert "not found in ZIP" in body["failed"][0]["error"]


def test_bulk_endpoint_reports_header_only_csv_as_a_failed_import(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": (
                "bulk.csv",
                b"holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n",
                "text/csv",
            ),
            "pdf_zip": ("docs.zip", _zip_bytes({"doc.pdf": _pdf_bytes()}), "application/zip"),
        },
    )

    assert response.status_code == 200
    result = response.json()["data"]
    assert result["registered_count"] == 0
    assert result["failed_count"] == 1
    assert result["total"] == result["failed_count"]
    assert "at least one document row" in result["failed"][0]["error"]


def test_bulk_endpoint_rejects_oversized_csv_before_parsing(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
    monkeypatch.setattr(document_endpoints, "MAX_BULK_CSV_BYTES", 8)

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": ("bulk.csv", b"holder_name,document_type", "text/csv"),
            "pdf_zip": ("docs.zip", _zip_bytes({"doc.pdf": _pdf_bytes()}), "application/zip"),
        },
    )

    assert response.status_code == 413
    assert "CSV file exceeds" in response.json()["error"]["message"]


def test_bulk_endpoint_rejects_invalid_csv_encoding(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": ("bulk.csv", b"\xff\xfe", "text/csv"),
            "pdf_zip": ("docs.zip", _zip_bytes({"doc.pdf": _pdf_bytes()}), "application/zip"),
        },
    )

    assert response.status_code == 400
    assert response.json()["error"]["message"] == "CSV file must use valid UTF-8 encoding."


def test_bulk_endpoint_rejects_oversized_zip_before_expansion(client, monkeypatch):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = _fake_db
    monkeypatch.setattr(document_endpoints, "MAX_ZIP_BYTES", 8)

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": (
                "bulk.csv",
                b"holder_name,document_type,holder_email,qr_position,department,issue_year,pdf_filename\n",
                "text/csv",
            ),
            "pdf_zip": ("docs.zip", _zip_bytes({"doc.pdf": _pdf_bytes()}), "application/zip"),
        },
    )

    assert response.status_code == 413
    assert "ZIP file exceeds" in response.json()["error"]["message"]


def test_bulk_registration_hides_unexpected_exception_details(caplog):
    actor = _admin_actor()
    db = MagicMock()
    parsed_rows = [{
        "row": 1,
        "holder_name": "Jean",
        "document_type": "DEG",
        "department": "Computer Science",
        "issue_year": 2026,
        "grade_class": None,
        "custom_document_id": None,
        "evidence_type": None,
        "holder_email": None,
        "student_number": None,
        "pdf_filename": "doc.pdf",
        "pdf_key": "doc.pdf",
    }]

    with patch(
        "app.services.bulk_document_service.create_document_record",
        side_effect=RuntimeError("database password leaked"),
    ):
        result = register_bulk_documents(
            db=db,
            actor=actor,
            parsed_rows=parsed_rows,
            failed=[],
            pdfs={"doc.pdf": _pdf_bytes()},
            dry_run=False,
        )

    assert result["failed"][0]["error"] == "Document could not be registered due to an internal error."
    assert "database password leaked" not in caplog.text


def test_bulk_registration_keeps_successful_rows_when_later_row_fails():
    engine = create_engine("sqlite:///:memory:")
    metadata = MetaData()
    rows_table = Table(
        "bulk_rows",
        metadata,
        Column("public_id", String, primary_key=True),
    )
    metadata.create_all(engine)
    db = sessionmaker(bind=engine)()
    actor = _admin_actor()
    actor.institution.default_evidence_type = "full_transcript"
    parsed_rows = [
        {
            "row": number,
            "holder_name": name,
            "document_type": "DEG",
            "department": "Computer Science",
            "issue_year": 2026,
            "grade_class": None,
            "custom_document_id": None,
            "evidence_type": None,
            "holder_email": None,
            "student_number": None,
            "pdf_filename": f"{name}.pdf",
            "pdf_key": f"{name.casefold()}.pdf",
        }
        for number, name in enumerate(("First", "Broken"), start=1)
    ]

    def create_document(**kwargs):
        holder_name = kwargs["holder_name"]
        db.execute(insert(rows_table).values(public_id=holder_name))
        kwargs["storage_artifacts"].append(f"{holder_name}-source.pdf")
        if holder_name == "Broken":
            kwargs["storage_artifacts"].append("stamped/Broken.pdf")
            raise RuntimeError("simulated row failure")
        return SimpleNamespace(
            holder_name=holder_name,
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class=None,
            public_document_id="DOC-FIRST",
            status=SimpleNamespace(value="pending_approval"),
            holder_email=None,
            student=None,
        )

    try:
        with (
            patch("app.services.bulk_document_service.create_document_record", side_effect=create_document),
            patch("app.services.bulk_document_service.storage") as mock_storage,
        ):
            result = register_bulk_documents(
                db=db,
                actor=actor,
                parsed_rows=parsed_rows,
                failed=[],
                pdfs={"first.pdf": _pdf_bytes(), "broken.pdf": _pdf_bytes()},
                dry_run=False,
            )

        committed_ids = db.execute(select(rows_table.c.public_id)).scalars().all()
        assert committed_ids == ["First"]
        assert result["registered_count"] == 1
        assert result["failed_count"] == 1
        assert [call.args[0] for call in mock_storage.return_value.delete.call_args_list] == [
            "Broken-source.pdf",
            "stamped/Broken.pdf",
        ]
    finally:
        db.close()
        engine.dispose()


@pytest.mark.parametrize("dry_run,commit_fails", [(True, False), (False, True)])
def test_bulk_registration_cleans_staged_storage_when_transaction_is_not_committed(dry_run, commit_fails):
    actor = _admin_actor()
    db = MagicMock()
    if commit_fails:
        db.commit.side_effect = RuntimeError("simulated commit failure")
    parsed = {
        "row": 1,
        "holder_name": "Preview Holder",
        "document_type": "DEG",
        "department": "Computer Science",
        "issue_year": 2026,
        "grade_class": None,
        "custom_document_id": None,
        "evidence_type": None,
        "holder_email": None,
        "student_number": None,
        "pdf_filename": "preview.pdf",
        "pdf_key": "preview.pdf",
    }
    doc = SimpleNamespace(
        holder_name="Preview Holder",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class=None,
        public_document_id="DOC-PREVIEW",
        status=SimpleNamespace(value="pending_approval"),
        holder_email=None,
        student=None,
    )

    def create_document(**kwargs):
        kwargs["storage_artifacts"].append("Preview Holder-source.pdf")
        return doc

    with (
        patch("app.services.bulk_document_service.create_document_record", side_effect=create_document),
        patch("app.services.bulk_document_service.storage") as mock_storage,
    ):
        if commit_fails:
            with pytest.raises(RuntimeError, match="simulated commit failure"):
                register_bulk_documents(
                    db=db,
                    actor=actor,
                    parsed_rows=[parsed],
                    failed=[],
                    pdfs={"preview.pdf": _pdf_bytes()},
                    dry_run=dry_run,
                )
        else:
            register_bulk_documents(
                db=db,
                actor=actor,
                parsed_rows=[parsed],
                failed=[],
                pdfs={"preview.pdf": _pdf_bytes()},
                dry_run=dry_run,
            )

    mock_storage.return_value.delete.assert_called_once_with("Preview Holder-source.pdf")


def test_registrar_bulk_registration_sends_one_admin_notice_after_commit():
    actor = _admin_actor()
    actor.role = UserRole.registrar
    actor.email = "registrar@example.test"
    db = MagicMock()
    event_order = []
    db.commit.side_effect = lambda: event_order.append("commit")
    parsed_rows = [
        {
            "row": row_number,
            "holder_name": f"Holder {row_number}",
            "document_type": "DEG",
            "department": "Computer Science",
            "issue_year": 2026,
            "grade_class": None,
            "custom_document_id": None,
            "evidence_type": None,
            "holder_email": None,
            "student_number": None,
            "pdf_filename": f"doc{row_number}.pdf",
            "pdf_key": f"doc{row_number}.pdf",
        }
        for row_number in (1, 2)
    ]

    def create_document(**kwargs):
        return SimpleNamespace(
            holder_name=kwargs["holder_name"],
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class=None,
            public_document_id=f"DOC-{kwargs['holder_name']}",
            status=SimpleNamespace(value="pending_approval"),
            holder_email=None,
            student=None,
        )

    def record_notification(*_args, **_kwargs):
        event_order.append("notification")

    with (
        patch("app.services.bulk_document_service.create_document_record", side_effect=create_document),
        patch("app.services.bulk_document_service.dispatch_email_async", side_effect=record_notification) as dispatch,
    ):
        result = register_bulk_documents(
            db=db,
            actor=actor,
            parsed_rows=parsed_rows,
            failed=[],
            pdfs={"doc1.pdf": _pdf_bytes(), "doc2.pdf": _pdf_bytes()},
            dry_run=False,
        )

    assert result["registered_count"] == 2
    assert event_order == ["commit", "notification"]
    dispatch.assert_called_once()
    assert dispatch.call_args.args[1].__name__ == "send_bulk_pending_approval_admin_notice"
    assert dispatch.call_args.kwargs["pending_count"] == 2
    assert dispatch.call_args.kwargs["to_email"] == actor.institution.official_email
    assert dispatch.call_args.kwargs["dashboard_url"].endswith("/dashboard/documents/pending")


def test_bulk_template_includes_pdf_filename(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    response = client.get("/api/v1/documents/bulk/template")
    assert response.status_code == 200
    assert b"pdf_filename" in response.content


def test_parse_bulk_csv_with_minimal_required_columns_only():
    current_year = datetime.now(timezone.utc).year
    csv_text = "holder_name,document_type,holder_email,qr_position,pdf_filename\nAlice Smith,DEG,alice@test.com,bottom_right,alice.pdf\n"
    parsed, failed = parse_bulk_csv(csv_text, terms_agreed=True)
    assert failed == []
    assert len(parsed) == 1
    assert parsed[0]["holder_name"] == "Alice Smith"
    assert parsed[0]["document_type"] == "DEG"
    assert parsed[0]["holder_email"] == "alice@test.com"
    assert parsed[0]["qr_position"] == "bottom_right"
    assert parsed[0]["department"] == "General"
    assert parsed[0]["issue_year"] == current_year
    assert parsed[0]["pdf_key"] == "alice.pdf"


def test_parse_bulk_csv_with_qr_position():
    csv_text = (
        "holder_name,document_type,holder_email,pdf_filename,qr_position\n"
        "Bob Jones,CRT,bob@test.com,bob.pdf,top_left\n"
    )
    parsed, failed = parse_bulk_csv(csv_text, terms_agreed=True)
    assert failed == []
    assert len(parsed) == 1
    assert parsed[0]["qr_position"] == "top_left"
