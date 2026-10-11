"""Applying as an institution: required details, the accreditation document, and what the super admin can see."""
import io
import uuid

import pypdf
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api import deps
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.schemas.institution import InstitutionCreate
from app.services import storage as storage_module


def _application(**overrides):
    data = {
        "name": "Test Academy", "code": "TSTA", "official_email": "admin@testacademy.ac.rw", "password": "Strong#Pass123",
        "institution_type": "University", "registration_number": "RTB/1/2026", "accreditation_body": "Rwanda TVET Board",
        "phone_number": "+250788123456", "physical_address": "Kigali", "applicant_name": "Jean Test",
    }
    data.update(overrides)
    return data


def _fresh(prefix: str) -> dict:
    tag = uuid.uuid4().hex[:6]
    return {"name": f"{prefix} Academy {tag}", "code": f"{prefix[0]}{tag.upper()}", "official_email": f"{prefix.lower()}-{tag}@{prefix.lower()}.ac.rw"}


def _pdf() -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=200, height=200)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


class _Store:
    def __init__(self):
        self.files = {}

    def save(self, key, data):
        self.files[key] = data

    def read(self, key):
        return self.files[key]


@pytest.fixture
def world(db, monkeypatch):
    store = _Store()
    monkeypatch.setattr(storage_module, "storage", lambda: store)
    from unittest.mock import MagicMock

    from app.api.v1.endpoints import institutions as institutions_endpoints

    allow = MagicMock()
    allow.allow_request.return_value = True
    monkeypatch.setattr(institutions_endpoints, "_registration_limiter", allow)  # five applications an hour per address is a real limit
    app.dependency_overrides[deps.get_db] = lambda: db
    yield db, store
    app.dependency_overrides.clear()


def _apply(client, **overrides):
    response = client.post("/api/v1/institutions/request", json=_application(**overrides))
    assert response.status_code == 200, response.text
    return response.json()["data"]["id"]


def test_every_detail_the_super_admin_needs_is_required():
    InstitutionCreate(**_application())
    for missing in ("institution_type", "registration_number", "accreditation_body", "phone_number", "physical_address", "applicant_name"):
        data = _application()
        del data[missing]
        with pytest.raises(ValidationError):
            InstitutionCreate(**data)


def test_password_needs_ten_characters_and_type_and_website_are_checked():
    with pytest.raises(ValidationError):
        InstitutionCreate(**_application(password="Short#123"))
    with pytest.raises(ValidationError):
        InstitutionCreate(**_application(institution_type="Spaceship"))
    with pytest.raises(ValidationError):
        InstitutionCreate(**_application(website="javascript:alert(1)"))
    assert InstitutionCreate(**_application(website=" https://testacademy.ac.rw ")).website == "https://testacademy.ac.rw"
    assert InstitutionCreate(**_application(website="  ")).website is None


def test_the_document_is_kept_and_the_super_admin_can_open_it(world):
    db, store = world
    client = TestClient(app, raise_server_exceptions=True)
    application_id = _apply(client, **_fresh("Doc"))
    upload = client.post(f"/api/v1/institutions/request/{application_id}/accreditation-file",
                         files={"file": ("../../evil name.pdf", _pdf(), "application/pdf")})
    assert upload.status_code == 200, upload.text
    row = db.get(Institution, uuid.UUID(application_id))
    assert row.accreditation_file_key.startswith(f"accreditation/{application_id}/") and row.accreditation_file_key.endswith(".pdf")
    assert row.accreditation_file_name == "evil name.pdf" and len(row.accreditation_file_sha256) == 64
    assert store.files[row.accreditation_file_key].startswith(b"%PDF")

    again = client.post(f"/api/v1/institutions/request/{application_id}/accreditation-file",
                        files={"file": ("a.pdf", _pdf(), "application/pdf")})
    assert again.status_code == 409  # only one document is accepted

    admin = User(email=f"sa-{uuid.uuid4().hex[:6]}@dvs.rw", password_hash="x", role=UserRole.super_admin, is_active=True)
    app.dependency_overrides[deps.get_current_user] = lambda: admin
    shown = client.get(f"/api/v1/admin/institutions/{application_id}/accreditation-file")
    assert shown.status_code == 200 and shown.headers["content-type"] == "application/pdf"
    assert shown.headers["x-content-type-options"] == "nosniff" and shown.content.startswith(b"%PDF")
    detail = client.get(f"/api/v1/admin/institutions/{application_id}").json()["data"]
    assert detail["has_accreditation_file"] is True and detail["institution_type"] == "University"
    assert detail["accreditation_body"] == "Rwanda TVET Board"


@pytest.mark.parametrize("content,name", [
    (b"MZ\x90\x00 this is a program", "malware.pdf"),
    (b"<html><script>alert(1)</script></html>", "page.png"),
    (b"", "empty.pdf"),
])
def test_only_real_pdf_png_or_jpeg_files_are_kept_whatever_the_name_says(world, content, name):
    db, store = world
    client = TestClient(app, raise_server_exceptions=True)
    application_id = _apply(client, **_fresh("Bad"))
    response = client.post(f"/api/v1/institutions/request/{application_id}/accreditation-file",
                           files={"file": (name, content, "application/pdf")})
    assert response.status_code == 400
    assert db.get(Institution, uuid.UUID(application_id)).accreditation_file_key is None and not store.files


def test_a_document_cannot_be_added_to_an_application_that_is_no_longer_pending(world):
    db, store = world
    client = TestClient(app, raise_server_exceptions=True)
    application_id = _apply(client, **_fresh("Done"))
    db.get(Institution, uuid.UUID(application_id)).status = InstitutionStatus.approved
    db.flush()
    response = client.post(f"/api/v1/institutions/request/{application_id}/accreditation-file",
                           files={"file": ("a.pdf", _pdf(), "application/pdf")})
    assert response.status_code == 409 and not store.files
    unknown = client.post(f"/api/v1/institutions/request/{uuid.uuid4()}/accreditation-file",
                          files={"file": ("a.pdf", _pdf(), "application/pdf")})
    assert unknown.status_code == 404


def test_a_name_made_of_wildcard_characters_does_not_clash_with_other_names(world):
    client = TestClient(app, raise_server_exceptions=True)
    _apply(client, **_fresh("Alpha"))
    other = _fresh("Gamma")
    other["name"] = "%%%"
    assert client.post("/api/v1/institutions/request", json=_application(**other)).status_code == 200
