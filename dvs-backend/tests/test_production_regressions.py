"""Regression coverage for the September production-readiness review."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from starlette.requests import Request

from app.core.config import settings
from app.core.database import Base
from app.core.security import ALGORITHM, create_access_token
from app.api.deps import token_issued_before_password_change
from app.middleware.csrf import validate_csrf
from app.models.refresh_session import RefreshSession
from app.services import otp_service, refresh_session_service as sessions
from app.services.document_service import _safe_storage_id
from app.services.trial_service import check_issuance_permitted


@pytest.mark.parametrize("path,authorization,cookie", [
    ("/api/v1/documents", "Basic abc", "access_token"),
    ("/api/v1/documents/DOC-1/revoke", "Basic abc", "access_token"),
])
def test_cookie_actions_cannot_bypass_csrf(path, authorization, cookie):
    request = Request({"type": "http", "method": "POST", "path": path,
        "headers": [(b"cookie", f"{cookie}=session".encode()),
                    (b"authorization", authorization.encode())]})
    next_call = AsyncMock()
    response = asyncio.run(validate_csrf(request, next_call))
    assert response.status_code == 403
    next_call.assert_not_awaited()


@pytest.mark.parametrize("path", ["/api/v1/auth/refresh", "/api/v1/auth/logout"])
def test_refresh_and_logout_are_csrf_exempt_by_design(path):
    """Both are called when no CSRF token can be relied on (expired or cleared session).
    Cookies are SameSite=strict in production, so a cross-site POST carries no cookie."""
    request = Request({"type": "http", "method": "POST", "path": path,
        "headers": [(b"cookie", b"refresh_token=session")]})
    next_call = AsyncMock()
    asyncio.run(validate_csrf(request, next_call))
    next_call.assert_awaited_once()


@pytest.mark.parametrize("jti", [None, "bad-id", str(uuid4())])
def test_unregistered_refresh_sessions_are_rejected(jti):
    db = MagicMock()
    db.query.return_value.filter.return_value.with_for_update.return_value.first.return_value = None
    with pytest.raises(ValueError, match="refresh_invalid"):
        sessions.rotate_refresh_token(db, uuid4(), jti)
    db.add.assert_not_called()


def test_refresh_rotation_and_reuse_revoke_descendants():
    # Real SQL persistence, not mocked .commit(). PostgreSQL locking is tested separately.
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as db:
        user_id = uuid4()
        original = sessions.issue_refresh_token(db, user_id)
        original_id = jwt.decode(original, settings.SECRET_KEY, algorithms=[ALGORITHM])["jti"]
        child = sessions.rotate_refresh_token(db, user_id, original_id)
        child_id = jwt.decode(child, settings.SECRET_KEY, algorithms=[ALGORITHM])["jti"]
        assert child_id != original_id
        with pytest.raises(ValueError, match="refresh_reuse"):
            sessions.rotate_refresh_token(db, user_id, original_id)
        db.expire_all()
        assert all(row.revoked_at for row in db.query(RefreshSession).all())
        with pytest.raises(ValueError, match="refresh_reuse"):
            sessions.rotate_refresh_token(db, user_id, child_id)


def test_revocation_failure_is_not_silently_accepted():
    db = MagicMock()
    db.commit.side_effect = RuntimeError("database unavailable")
    with pytest.raises(RuntimeError):
        sessions.revoke_family(db, uuid4())
    db.rollback.assert_called_once()


def test_new_access_token_survives_same_second_password_change():
    changed_at = datetime.now(timezone.utc)
    token = create_access_token(str(uuid4()))
    payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])
    user = SimpleNamespace(password_changed_at=changed_at)
    assert not token_issued_before_password_change(payload, user)
    assert token_issued_before_password_change({"iat": changed_at.timestamp() - 0.001}, user)


def test_otp_can_only_be_consumed_once_concurrently(monkeypatch):
    monkeypatch.setattr(otp_service, "_redis_client", lambda: None)
    otp_service.store_otp_code("concurrent", "123456")
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda _: otp_service.validate_otp_code("concurrent", "123456"), range(20)))
    assert results.count(True) == 1


def test_custom_ids_do_not_overwrite_other_credentials():
    ids = ["A/B", "A_B", "A//B", "A__B", "ABC-2026"]
    assert len({_safe_storage_id(value) for value in ids}) == len(ids)
    assert _safe_storage_id("ABC-2026") == "ABC-2026"


def test_expired_trial_returns_policy_error_not_name_error(monkeypatch):
    monkeypatch.setattr(settings, "ENABLE_PAYMENT_TRIAL_MODULE", True)
    inst = SimpleNamespace(trial_paused=False, billing_status="trial", docs_issued_count=1,
        trial_doc_quota=150, trial_end_date=datetime.now(timezone.utc) - timedelta(days=1))
    with pytest.raises(HTTPException) as exc:
        check_issuance_permitted(inst)
    assert exc.value.status_code == 403
    assert exc.value.detail["code"] == "TRIAL_EXPIRED_ISSUANCE_BLOCKED"
