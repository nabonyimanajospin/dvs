import io
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from fastapi import UploadFile
from unittest.mock import MagicMock

from app.api.v1.endpoints.templates import (
    get_job_status,
    MAX_TEMPLATE_CSV_BYTES,
    MAX_TEMPLATE_CSV_ROWS,
    read_template_csv,
    require_template_entitlement,
)
from app.core.config import settings
from app.models.enums import SubscriptionStatus, UserRole
from app.models.user import User


def _subscription_db(plan_slug: str, *, is_comped: bool = True, status=SubscriptionStatus.active):
    plan = SimpleNamespace(slug=plan_slug, period_days=365)
    subscription = SimpleNamespace(
        plan=plan,
        is_comped=is_comped,
        status=status,
        current_period_start=datetime.now(timezone.utc).replace(tzinfo=None),
        current_period_end=None,
        comp_end_date=None,
    )
    query = MagicMock()
    query.options.return_value.filter.return_value.first.return_value = subscription
    db = MagicMock()
    db.query.return_value = query
    return db


@pytest.mark.parametrize("slug", ["growth", "institutional"])
def test_template_access_accepts_enabled_template_plans(monkeypatch, slug):
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)
    user = User(role=UserRole.registrar, institution_id=uuid4())

    assert require_template_entitlement(user, _subscription_db(slug)) is user


def test_template_access_denies_free_plan(monkeypatch):
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)
    user = User(role=UserRole.institution_admin, institution_id=uuid4())

    with pytest.raises(HTTPException) as exc:
        require_template_entitlement(user, _subscription_db("free"))

    assert exc.value.status_code == 403
    assert "Growth" in exc.value.detail


@pytest.mark.parametrize("slug", ["professional", "enterprise", "starter"])
def test_template_access_denies_legacy_and_starter_plans(monkeypatch, slug):
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", False)
    user = User(role=UserRole.institution_admin, institution_id=uuid4())

    with pytest.raises(HTTPException) as exc:
        require_template_entitlement(user, _subscription_db(slug))

    assert exc.value.status_code == 403


def test_template_access_denies_past_due_paid_subscription(monkeypatch):
    monkeypatch.setattr(settings, "BILLING_CHARGES_ENABLED", True)
    user = User(role=UserRole.institution_admin, institution_id=uuid4())

    with pytest.raises(HTTPException) as exc:
        require_template_entitlement(
            user,
            _subscription_db("growth", is_comped=False, status=SubscriptionStatus.past_due),
        )

    assert exc.value.status_code == 402


def test_generate_endpoint_assigns_uuid4_job_ids():
    import inspect
    from app.api.v1.endpoints import templates as templates_mod

    source = inspect.getsource(templates_mod.generate_from_template)
    assert "job_id = uuid.uuid4()" in source
    assert "TemplateGenerationJob" in source
    assert templates_mod.uuid.uuid4().version == 4


def test_template_job_status_is_scoped_to_owning_institution():
    job_id = uuid4()
    owner = User(role=UserRole.registrar, institution_id=uuid4())
    other_institution = User(role=UserRole.registrar, institution_id=uuid4())
    job = SimpleNamespace(status="completed", success_count=1, failed_count=0, error=None)

    def session_for(institution_id):
        query = MagicMock()
        query.filter.return_value.first.return_value = job if institution_id == owner.institution_id else None
        db = MagicMock()
        db.query.return_value = query
        return db

    response_data = get_job_status(str(job_id), owner, session_for(owner.institution_id))["data"]
    assert response_data == {"status": "completed", "success": 1, "failed": 0}
    assert "details" not in response_data
    with pytest.raises(HTTPException) as exc:
        get_job_status(str(job_id), other_institution, session_for(other_institution.institution_id))
    assert exc.value.status_code == 404
    with pytest.raises(HTTPException) as exc:
        get_job_status("not-a-uuid", owner, session_for(owner.institution_id))
    assert exc.value.status_code == 404


def test_template_csv_reader_accepts_bom_and_case_insensitive_extension():
    upload = UploadFile(file=io.BytesIO(b"\xef\xbb\xbfholder_name\nTest Holder\n"), filename="batch.CSV")

    assert read_template_csv(upload) == "holder_name\nTest Holder\n"


@pytest.mark.parametrize(
    "filename,content,status",
    [
        ("batch.txt", b"holder_name\nTest\n", 400),
        ("batch.csv", b"\xff\xfe", 400),
        ("batch.csv", b"", 400),
        ("batch.csv", b"holder_name\n", 400),
        ("batch.csv", b"holder_name, holder_name \nA,B\n", 400),
        ("batch.csv", b"x" * (MAX_TEMPLATE_CSV_BYTES + 1), 413),
        ("batch.csv", ("holder_name\n" + "Test\n" * (MAX_TEMPLATE_CSV_ROWS + 1)).encode(), 400),
    ],
    ids=["invalid-extension", "invalid-encoding", "empty-file", "header-only", "duplicate-headers", "oversized-file", "too-many-rows"],
)
def test_template_csv_reader_rejects_invalid_and_oversized_uploads(filename, content, status):
    upload = UploadFile(file=io.BytesIO(content), filename=filename)

    with pytest.raises(HTTPException) as exc:
        read_template_csv(upload)

    assert exc.value.status_code == status
