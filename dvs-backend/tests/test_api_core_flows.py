import pytest

pytest.importorskip("fastapi")
pytest.importorskip("pydantic")
pytest.importorskip("pydantic_settings")
pytest.importorskip("jose")
pytest.importorskip("passlib")
pytest.importorskip("email_validator")

from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4
from datetime import datetime, timezone

from fastapi.testclient import TestClient

from app.api import deps as deps_module
from app.api.v1.endpoints import admin as admin_endpoints
from app.api.v1.endpoints import auth as auth_endpoints
from app.api.v1.endpoints import documents as document_endpoints
from app.api.v1.endpoints import institutions as institution_endpoints
from app.api.v1.endpoints import verification as verification_endpoints
from app.main import app
from app.models.enums import UserRole, InstitutionStatus
from tests.conftest import make_login_db


def override_get_db_with(user):
    def _override():
        yield make_login_db(user)

    return _override


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_auth_login_success_returns_token_envelope(client, monkeypatch):
    user = SimpleNamespace(
        id=uuid4(),
        email="admin@dvs.rw",
        password_hash="hashed",
        is_active=True,
        role=UserRole.institution_admin,
        password_changed_at=None,
        institution_id=None,
    )
    app.dependency_overrides[auth_endpoints.get_db] = override_get_db_with(user)
    monkeypatch.setattr(auth_endpoints, "verify_password", lambda plain, hashed: plain == "secret")
    monkeypatch.setattr(auth_endpoints, "create_access_token", lambda subject: f"token-for-{subject}")

    response = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@dvs.rw", "password": "secret"},
        headers={"x-request-id": "login-success"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert "access_token" not in body["data"]
    assert "access_token" in response.cookies
    assert body["data"]["token_type"] == "bearer"
    assert body["request_id"] == "login-success"


def test_institution_request_success_returns_envelope(client, monkeypatch):
    monkeypatch.setattr(
        institution_endpoints,
        "create_institution_request",
        lambda _db, payload: SimpleNamespace(
            id=uuid4(),
            name=payload.name.strip(),
            code=payload.code.strip().upper(),
            official_email=payload.official_email.lower(),
            status=SimpleNamespace(value="pending"),
            created_at=SimpleNamespace(isoformat=lambda: "2026-04-22T09:00:00"),
        ),
    )
    app.dependency_overrides[institution_endpoints.get_db] = lambda: iter([None])

    response = client.post(
        "/api/v1/institutions/request",
        json={
            "name": "Adventist University of Central Africa",
            "code": "auca",
            "official_email": "admin@auca.ac.rw",
            "password": "ChangeThisNow123!",
            "institution_type": "University",
            "registration_number": "RTB/ACCRED/2024/0912",
            "accreditation_body": "Rwanda TVET Board",
            "phone_number": "+250788123456",
            "physical_address": "Kigali, Gasabo",
            "applicant_name": "Jean Test",
        },
        headers={"x-request-id": "institution-request"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["code"] == "AUCA"
    assert body["data"]["status"] == "pending"
    assert body["request_id"] == "institution-request"


def test_institution_request_conflict_uses_error_envelope(client, monkeypatch):
    from fastapi import HTTPException

    def raise_duplicate(_db, _payload):
        raise HTTPException(status_code=409, detail="Institution already exists")

    monkeypatch.setattr(institution_endpoints, "create_institution_request", raise_duplicate)
    app.dependency_overrides[institution_endpoints.get_db] = lambda: iter([None])

    response = client.post(
        "/api/v1/institutions/request",
        json={
            "name": "AUCA",
            "code": "AUCA",
            "official_email": "admin@auca.ac.rw",
            "password": "ChangeThisNow123!",
            "institution_type": "University",
            "registration_number": "RTB/ACCRED/2024/0912",
            "accreditation_body": "Rwanda TVET Board",
            "phone_number": "+250788123456",
            "physical_address": "Kigali, Gasabo",
            "applicant_name": "Jean Test",
        },
        headers={"x-request-id": "institution-conflict"},
    )

    body = response.json()
    assert response.status_code == 409
    assert body["success"] is False
    assert body["error"]["code"] == "HTTP_409"
    assert body["request_id"] == "institution-conflict"


def test_verification_rate_limited_returns_envelope(client, monkeypatch):
    monkeypatch.setattr(verification_endpoints._rate_limiter, "allow_request", lambda _ip: False)

    response = client.get(
        "/api/v1/verification/AUCA-DEG-2026-TEST12345678",
        headers={"x-request-id": "verify-rate-limit"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["status"] == "RATE_LIMITED"
    assert body["request_id"] == "verify-rate-limit"


def test_document_create_success_returns_envelope(client, monkeypatch):
    registrar_user = SimpleNamespace(
        role=UserRole.registrar,
        id=uuid4(),
        institution_id=uuid4(),
        institution=SimpleNamespace(
            code="AUCA",
            status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc),
        ),
        password_changed_at=datetime.now(timezone.utc),
    )
    app.dependency_overrides[deps_module.get_current_user] = lambda: registrar_user
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([None])

    monkeypatch.setattr(
        document_endpoints,
        "create_document_record",
        lambda **_kwargs: SimpleNamespace(
            id=uuid4(),
            public_document_id="AUCA-DEG-2026-ABC123DEF456",
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2026,
            grade_class="First Class Honors",
            status=SimpleNamespace(value="active"),
            qr_code_path="AUCA-DEG-2026-ABC123DEF456.png",
            file_object_key=None,
            stamped_pdf_key=None,
            created_at=SimpleNamespace(isoformat=lambda: "2026-04-22T12:00:00"),
        ),
    )

    response = client.post(
        "/api/v1/documents",
        data={
            "holder_name": "Jean Pierre",
            "document_type": "DEG",
            "department": "Computer Science",
            "issue_year": "2026",
            "grade_class": "First Class Honors",
        },
        headers={"x-request-id": "document-create"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["public_document_id"] == "AUCA-DEG-2026-ABC123DEF456"
    assert body["data"]["qr_public_url"] == "/api/v1/verification/AUCA-DEG-2026-ABC123DEF456/qr"
    assert body["request_id"] == "document-create"


def test_document_revoke_forbidden_uses_error_envelope(client, monkeypatch):
    from fastapi import HTTPException

    admin_user = SimpleNamespace(
        role=UserRole.institution_admin,
        id=uuid4(),
        institution_id=uuid4(),
        institution=SimpleNamespace(
            status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc),
        ),
        password_changed_at=datetime.now(timezone.utc),
    )
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[document_endpoints.get_db] = lambda: iter([None])

    def forbid_revoke(**_kwargs):
        raise HTTPException(status_code=403, detail="Cannot revoke another institution document")

    monkeypatch.setattr(document_endpoints, "revoke_document_record", forbid_revoke)

    response = client.post(
        "/api/v1/documents/AUCA-DEG-2026-ABC123DEF456/revoke",
        headers={"x-request-id": "revoke-forbidden"},
    )

    body = response.json()
    assert response.status_code == 403
    assert body["success"] is False
    assert body["error"]["code"] == "HTTP_403"
    assert body["request_id"] == "revoke-forbidden"


def test_admin_pending_institutions_returns_data_for_super_admin(client, monkeypatch):
    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[admin_endpoints.get_db] = lambda: iter([None])

    monkeypatch.setattr(
        admin_endpoints,
        "list_pending_institutions_service",
        lambda _db: [
            SimpleNamespace(
                id=uuid4(),
                name="AUCA",
                code="AUCA",
                official_email="admin@auca.ac.rw",
                status=SimpleNamespace(value="pending"),
                created_at=SimpleNamespace(isoformat=lambda: "2026-04-22T10:00:00"),
            )
        ],
    )

    response = client.get("/api/v1/admin/institutions/pending", headers={"x-request-id": "pending-list"})

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"][0]["name"] == "AUCA"
    assert body["request_id"] == "pending-list"


def test_admin_approve_institution_success_returns_envelope(client, monkeypatch):
    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[admin_endpoints.get_db] = lambda: iter([None])

    monkeypatch.setattr(admin_endpoints, "approve_institution_service", lambda **_kwargs: None)

    institution_id = str(uuid4())
    response = client.post(
        f"/api/v1/admin/institutions/{institution_id}/approve",
        headers={"x-request-id": "approve-institution"},
    )

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["status"] == "approved"
    assert body["data"]["institution_id"] == institution_id
    assert body["request_id"] == "approve-institution"


def test_admin_suspend_institution_not_found_uses_error_envelope(client, monkeypatch):
    from fastapi import HTTPException

    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[admin_endpoints.get_db] = lambda: iter([None])

    def missing_institution(**_kwargs):
        raise HTTPException(status_code=404, detail="Institution not found")

    monkeypatch.setattr(admin_endpoints, "suspend_institution_service", missing_institution)

    response = client.post(
        f"/api/v1/admin/institutions/{uuid4()}/suspend",
        headers={"x-request-id": "suspend-missing"},
    )

    body = response.json()
    assert response.status_code == 404
    assert body["success"] is False
    assert body["error"]["code"] == "HTTP_404"
    assert body["request_id"] == "suspend-missing"


def test_admin_create_user_rejects_super_admin_role_at_input_level(client):
    admin_user = SimpleNamespace(role=UserRole.super_admin, id=uuid4())
    app.dependency_overrides[deps_module.get_current_user] = lambda: admin_user
    app.dependency_overrides[admin_endpoints.get_db] = lambda: iter([None])

    response = client.post(
        "/api/v1/admin/users/create",
        json={
            "institution_id": str(uuid4()),
            "email": "ops@example.com",
            "password": "ChangeThisNow123!",
            "institution_type": "University",
            "registration_number": "RTB/ACCRED/2024/0912",
            "accreditation_body": "Rwanda TVET Board",
            "phone_number": "+250788123456",
            "physical_address": "Kigali, Gasabo",
            "applicant_name": "Jean Test",
            "role": "super_admin",
        },
        headers={"x-request-id": "admin-role-invalid"},
    )

    body = response.json()
    assert response.status_code == 422
    assert body["success"] is False
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert body["request_id"] == "admin-role-invalid"


def test_documents_list_returns_envelope_for_authorized_user(client, monkeypatch):
    inst_id = uuid4()
    registrar_user = SimpleNamespace(
        role=UserRole.registrar,
        id=uuid4(),
        institution_id=inst_id,
        institution=SimpleNamespace(
            id=inst_id,
            status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc),
        ),
        password_changed_at=datetime.now(timezone.utc),
    )
    app.dependency_overrides[deps_module.get_current_user] = lambda: registrar_user

    row = SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2026-ABC123DEF456",
        holder_name="Jean Pierre",
        document_type="DEG",
        department="Computer Science",
        issue_year=2026,
        grade_class="First Class Honors",
        status=SimpleNamespace(value="active"),
        created_at=SimpleNamespace(isoformat=lambda: "2026-04-22T11:00:00"),
        stamped_pdf_key=None,
        file_object_key=None,
    )
    query = MagicMock()
    query.filter.return_value = query
    query.order_by.return_value = query
    query.offset.return_value = query
    query.limit.return_value = query
    query.count.return_value = 1
    query.all.return_value = [row]
    db = MagicMock()
    db.query.return_value = query

    def mock_db():
        yield db

    app.dependency_overrides[document_endpoints.get_db] = mock_db

    response = client.get("/api/v1/documents", headers={"x-request-id": "documents-list"})

    body = response.json()
    assert response.status_code == 200
    assert body["success"] is True
    assert body["data"]["total"] == 1
    assert body["data"]["items"][0]["grade_class"] == "First Class Honors"
    assert body["request_id"] == "documents-list"


def test_otp_request_recipient_rate_limiting(client, monkeypatch):
    from app.models.enums import DocumentStatus
    mock_student = SimpleNamespace(email="student@example.com")
    mock_document = SimpleNamespace(
        id=uuid4(),
        public_document_id="AUCA-DEG-2026-TEST12345678",
        status=DocumentStatus.active,
        holder_email="student@example.com",
        student=mock_student,
        institution=SimpleNamespace(code="AUCA"),
    )

    mock_query = MagicMock()
    mock_query.filter.return_value = mock_query
    mock_query.first.return_value = mock_document

    mock_db = MagicMock()
    mock_db.query.return_value = mock_query

    app.dependency_overrides[verification_endpoints.get_db] = lambda: mock_db

    # Mock allow_request for client IP to return True, but email:student@example.com to return False
    original_allow = verification_endpoints._otp_request_limiter.allow_request

    def mock_allow(key: str) -> bool:
        if key == "email:student@example.com":
            return False
        return True

    monkeypatch.setattr(verification_endpoints._otp_request_limiter, "allow_request", mock_allow)

    response = client.post(
        "/api/v1/verification/AUCA-DEG-2026-TEST12345678/otp/request"
    )

    body = response.json()
    assert response.status_code == 429
    assert body["success"] is False
    assert "Too many verification codes requested" in body["error"]["message"]

