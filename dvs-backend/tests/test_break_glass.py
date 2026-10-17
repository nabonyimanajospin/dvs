"""The way back in for a platform administrator who cannot sign in."""
import uuid
from datetime import datetime, timezone

from app.core.security import verify_password
from app.models.enums import UserRole
from app.models.logs import AuditLog
from app.models.refresh_session import RefreshSession
from app.models.user import User
from app.services.break_glass_service import reset_super_admin_password, temporary_password

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _user(db, role, **extra):
    user = User(email=f"{role.value}-{uuid.uuid4().hex[:6]}@dvs.test", password_hash="old-hash", role=role, password_changed_at=NOW, **extra)
    db.add(user)
    db.flush()
    return user


def test_the_administrator_gets_a_temporary_password_and_must_choose_their_own(db):
    admin = _user(db, UserRole.super_admin)
    temporary = reset_super_admin_password(db, admin.email.upper())  # the email is matched without regard to capitals
    assert temporary and len(temporary) >= 16
    db.refresh(admin)
    assert verify_password(temporary, admin.password_hash)
    assert admin.must_change_password is True
    assert temporary not in admin.password_hash, "only a hash is stored"


def test_every_session_is_signed_out_and_the_reset_is_audited_without_the_password(db):
    admin = _user(db, UserRole.super_admin)
    session = RefreshSession(user_id=admin.id, family_id=uuid.uuid4(), expires_at=NOW.replace(year=NOW.year + 1))
    db.add(session)
    db.flush()
    temporary = reset_super_admin_password(db, admin.email)
    db.refresh(session)
    assert session.revoked_at is not None
    entry = db.query(AuditLog).filter_by(action="break_glass.super_admin_password_reset", target_id=str(admin.id)).one()
    assert entry.actor_role == "server_operator"
    assert temporary not in (entry.metadata_json or "")


def test_two_factor_is_switched_off_only_when_asked(db):
    admin = _user(db, UserRole.super_admin, mfa_enabled=True, mfa_secret_encrypted="secret", mfa_recovery_codes=["a", "b"])
    reset_super_admin_password(db, admin.email)
    db.refresh(admin)
    assert admin.mfa_enabled is True
    reset_super_admin_password(db, admin.email, reset_mfa=True)
    db.refresh(admin)
    assert admin.mfa_enabled is False and admin.mfa_secret_encrypted is None and admin.mfa_recovery_codes is None


def test_an_institution_user_can_never_be_reset_this_way(db):
    staff = _user(db, UserRole.institution_admin)
    assert reset_super_admin_password(db, staff.email) is None
    db.refresh(staff)
    assert staff.password_hash == "old-hash"
    assert reset_super_admin_password(db, "nobody@dvs.test") is None


def test_temporary_passwords_are_different_every_time_and_easy_to_type():
    first, second = temporary_password(), temporary_password()
    assert first != second
    assert not set(first) & set("0O1lI")
