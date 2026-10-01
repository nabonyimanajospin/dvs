from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.database import Base
from app.models.enums import UserRole
from app.models.refresh_session import RefreshSession
from app.models.support import PasswordResetToken
from app.models.user import User
from app.services import password_reset_service


def test_audit_failure_rolls_back_password_reset_and_session_revocation(monkeypatch):
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    expires = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=1)
    raw_token = "reset-token-for-transaction-test"

    with Session(engine) as db:
        user = User(
            email="registrar@example.test",
            password_hash="original-hash",
            role=UserRole.registrar,
            is_active=True,
        )
        db.add(user)
        db.flush()
        reset_token = PasswordResetToken(
            user_id=user.id,
            token_hash=password_reset_service._hash_token(raw_token),
            expires_at=expires,
        )
        refresh_session = RefreshSession(
            user_id=user.id,
            family_id=uuid4(),
            expires_at=expires,
        )
        db.add_all([reset_token, refresh_session])
        db.commit()
        user_id = user.id

        def fail_audit(*_args, **_kwargs):
            raise RuntimeError("audit store unavailable")

        monkeypatch.setattr(password_reset_service, "write_audit_log", fail_audit)
        with pytest.raises(RuntimeError, match="audit store unavailable"):
            password_reset_service.reset_password_with_token(db, raw_token, "A-new-password-123!")

        db.rollback()
        db.expire_all()
        assert db.get(User, user_id).password_hash == "original-hash"
        assert db.get(PasswordResetToken, reset_token.id).used_at is None
        assert db.get(RefreshSession, refresh_session.id).revoked_at is None

    engine.dispose()
