"""Regression tests for pilot sellability fixes (hash authority, bulk disable, prod fallbacks)."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.api.v1.endpoints import documents as document_endpoints
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.services.storage import stamped_asset_url, stamped_storage_key
from app.services.verification_service import _official_file_hash, _stored_file_hash_is_valid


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
    )
    return SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=inst.id,
        institution=inst,
        must_change_password=False,
        password_changed_at=datetime.now(timezone.utc),
    )


def test_official_file_hash_prefers_stamped():
    row = SimpleNamespace(file_sha256="original", stamped_file_sha256="stamped")
    assert _official_file_hash(row) == "stamped"
    row2 = SimpleNamespace(file_sha256="original", stamped_file_sha256=None)
    assert _official_file_hash(row2) == "original"


def test_stamped_storage_key_normalizes_filename_and_legacy_prefix():
    assert stamped_storage_key("doc.pdf") == "stamped/doc.pdf"
    assert stamped_storage_key("stamped/doc.pdf") == "stamped/doc.pdf"
    assert stamped_storage_key("/stamped/doc.pdf") == "stamped/doc.pdf"
    assert stamped_storage_key(r"stamped\doc.pdf") == "stamped/doc.pdf"
    assert stamped_asset_url("doc.pdf") == "/assets/stamped/doc.pdf"
    assert stamped_asset_url("stamped/doc.pdf") == "/assets/stamped/doc.pdf"


def test_stored_hash_check_reads_stamped_object():
    row = SimpleNamespace(
        stamped_pdf_key="doc.pdf",
        stamped_file_sha256="abc",
        file_object_key="original.pdf",
        file_sha256="def",
        file_hash_checked_at=None,
        file_hash_check_failed_at=None,
    )
    checked_at = datetime.now(timezone.utc)
    with patch("app.services.verification_service.storage") as storage_factory:
        backend = MagicMock()
        backend.read.return_value = b"pdf-bytes"
        storage_factory.return_value = backend
        with patch("app.services.verification_service.sha256_bytes", return_value="abc"):
            assert _stored_file_hash_is_valid(row, checked_at) is True
        backend.read.assert_called_once_with("stamped/doc.pdf")


def test_stored_hash_check_accepts_legacy_prefixed_stamped_object():
    row = SimpleNamespace(
        stamped_pdf_key="stamped/doc.pdf",
        stamped_file_sha256="abc",
        file_object_key="original.pdf",
        file_sha256="def",
        file_hash_checked_at=None,
        file_hash_check_failed_at=None,
    )
    checked_at = datetime.now(timezone.utc)
    with patch("app.services.verification_service.storage") as storage_factory:
        backend = MagicMock()
        backend.read.return_value = b"pdf-bytes"
        storage_factory.return_value = backend
        with patch("app.services.verification_service.sha256_bytes", return_value="abc"):
            assert _stored_file_hash_is_valid(row, checked_at) is True
        backend.read.assert_called_once_with("stamped/doc.pdf")


def test_bulk_endpoint_returns_501(client):
    actor = _admin_actor()
    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([MagicMock()])

    response = client.post(
        "/api/v1/documents/bulk",
        files={
            "csv_file": (
                "test.csv",
                b"holder_name,document_type,department,issue_year\nJean,DEG,CS,2026\n",
                "text/csv",
            )
        },
        data={"terms_agreed": "true"},
    )
    assert response.status_code == 501


def test_storage_refuses_local_fallback_in_production():
    from app.services import storage as storage_mod

    storage_mod._storage_instance = None
    with (
        patch("app.services.storage.settings") as settings,
        patch("app.services.storage.MinIOStorageBackend", side_effect=RuntimeError("minio down")),
    ):
        settings.MINIO_ENDPOINT = "minio:9000"
        settings.ENV = "production"
        with pytest.raises(RuntimeError, match="Refusing local-disk fallback"):
            storage_mod.get_storage()
    storage_mod._storage_instance = None
