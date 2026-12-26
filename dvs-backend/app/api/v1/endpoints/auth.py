import logging
import secrets
import time
from datetime import datetime, timedelta, timezone
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse  # noqa: F401
from jose import JWTError
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.responses import UTCJSONResponse
from app.api.deps import get_current_user
from app.core.config import settings
from app.core.cookies import clear_staff_session_cookies, set_staff_session_cookies
from app.core.database import get_db
from app.core.responses import success_response
from app.core.security import (
    create_access_token,
    hash_password,
    verify_password,
)
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.schemas.auth import (
    CurrentUserOut,
    GoogleLoginRequest,
    LoginRequest,
    TokenResponse,
)
from app.schemas.common import ApiResponse
from app.services.audit import write_audit_log
from app.services.login_limiter import LoginRateLimiter
from app.services.login_limiter_redis import RedisLoginRateLimiter
from app.services.user_profile import build_current_user_payload

router = APIRouter()

# DB-level lockout: 10 consecutive failures → 15-minute account lock
_DB_LOCKOUT_MAX_ATTEMPTS = 10
_DB_LOCKOUT_MINUTES = 15

_login_limiter = (
    RedisLoginRateLimiter(max_attempts=5, block_minutes=10)
    if settings.REDIS_URL
    else LoginRateLimiter(max_attempts=5, block_minutes=10)
)

from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter

_forgot_password_limiter = (
    RedisRateLimiter(max_requests=5, window_seconds=900)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=5, window_seconds=900)
)

logger = logging.getLogger(__name__)


def get_device_fingerprint(request: Request) -> str:
    import hashlib
    user_agent = request.headers.get("user-agent", "unknown")
    return hashlib.sha256(user_agent.encode()).hexdigest()


def _device_details(request: Request) -> dict:
    """The browser and address of this request, recorded with the session so the person can recognise it later."""
    return {
        "user_agent": request.headers.get("user-agent", "")[:300],
        "ip_address": request.client.host if request.client else None,
    }


_DECOY_HASH: str | None = None


def _spend_password_check(password: str) -> bool:
    """Run a full password hash comparison against a throwaway hash and always report no match."""
    global _DECOY_HASH
    if _DECOY_HASH is None:
        _DECOY_HASH = hash_password(secrets.token_urlsafe(16))
    verify_password(password, _DECOY_HASH)
    return False


def _check_db_lockout(user: User) -> None:
    """Raise 401 if the account is currently locked at the DB level."""
    locked_until = getattr(user, "locked_until", None)
    if locked_until is None:
        return
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if locked_until > now:
        raise HTTPException(status_code=401, detail="Invalid email or password")


def _record_db_login_failure(db: Session, user: User) -> None:
    """Increment login_attempts; lock the account when threshold is reached."""
    attempts = (getattr(user, "login_attempts", 0) or 0) + 1
    user.login_attempts = attempts
    if attempts >= _DB_LOCKOUT_MAX_ATTEMPTS:
        user.locked_until = (
            datetime.now(timezone.utc).replace(tzinfo=None)
            + timedelta(minutes=_DB_LOCKOUT_MINUTES)
        )


def _clear_db_login_failure(db: Session, user: User) -> None:
    """Reset lockout counters on successful authentication."""
    if (getattr(user, "login_attempts", 0) or 0) > 0 or getattr(user, "locked_until", None):
        user.login_attempts = 0
        user.locked_until = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=10, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = ""


def _staff_cookie_response(content: dict, access_token: str, refresh_token: str | None = None) -> JSONResponse:
    resp = UTCJSONResponse(content=content)
    set_staff_session_cookies(resp, access_token, refresh_token)
    return resp


@router.post("/login", response_model=ApiResponse[TokenResponse])
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    start = time.monotonic()
    client_ip = request.client.host if request.client else "unknown"
    normalized_email = payload.email.lower()
    limiter_key = f"{client_ip}:{normalized_email}"

    if _login_limiter.is_blocked(limiter_key):
        write_audit_log(
            db,
            action="auth.login.blocked",
            target_type="user",
            target_id=normalized_email,
            actor_user_id=None,
            actor_role="anonymous",
            metadata={"ip": client_ip},
        )
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password")

    db_start = time.monotonic()
    user_inst = (
        db.query(User, Institution)
        .outerjoin(Institution, User.institution_id == Institution.id)
        .filter(User.email == normalized_email)
        .first()
    )
    logger.debug("auth.login: db lookup took %.3fms", (time.monotonic() - db_start) * 1000)

    user, inst = (user_inst if user_inst else (None, None))

    if not user:
        institution = db.query(Institution).filter(Institution.official_email == normalized_email).first()
        if institution and institution.status in (InstitutionStatus.pending, InstitutionStatus.needs_info):
            # An applicant who has no account yet is told where the application stands, but only after proving
            # they know the password they chose when applying. Otherwise this would list who has applied.
            pending_hash = getattr(institution, "pending_password_hash", None)
            if pending_hash and verify_password(payload.password, pending_hash):
                detail_msg = (
                    "Your application requires additional information. Please check your email for administrative notes."
                    if institution.status == InstitutionStatus.needs_info
                    else "Your submission to join is under review. Our admin team will contact you once approval is complete."
                )
                raise HTTPException(status_code=403, detail=detail_msg)

    # DB-level lockout check before password verify to avoid timing oracle
    if user:
        _check_db_lockout(user)

    verify_start = time.monotonic()
    # An unknown email still pays for one password check, so response time does not tell the two cases apart.
    password_matches = verify_password(payload.password, user.password_hash) if user else _spend_password_check(payload.password)
    password_matches = bool(user) and password_matches
    logger.debug("auth.login: password verify took %.3fms", (time.monotonic() - verify_start) * 1000)

    if not user or not password_matches:
        _login_limiter.record_failure(limiter_key)
        if user:
            _record_db_login_failure(db, user)
        write_audit_log(
            db,
            action="auth.login.failed",
            target_type="user",
            target_id=normalized_email,
            actor_user_id=None,
            actor_role="anonymous",
            metadata={"ip": client_ip},
        )
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not user.is_active or getattr(user, "deleted_at", None) is not None:
        raise HTTPException(status_code=403, detail="User account is disabled")

    institution_id = getattr(user, "institution_id", None)
    if institution_id:
        if not inst:
            inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if inst and inst.status == InstitutionStatus.suspended:
            raise HTTPException(
                status_code=403,
                detail="Your institution has been suspended. Contact DDVS support.",
            )
        if inst and inst.status == InstitutionStatus.archived:
            raise HTTPException(
                status_code=403,
                detail="Your institution has been archived. Access is restricted.",
            )

    _login_limiter.record_success(limiter_key)
    _clear_db_login_failure(db, user)

    # R01: MFA gate
    if getattr(user, "mfa_enabled", False) and getattr(user, "mfa_secret_encrypted", None):
        from app.services.mfa_service import issue_mfa_challenge_token
        challenge_token = issue_mfa_challenge_token(str(user.id))
        content = success_response(
            data={
                "mfa_required": True,
                "mfa_challenge_token": challenge_token,
                "message": "MFA code required. Submit your TOTP code to /api/v1/auth/mfa/verify.",
            },
            request_id=getattr(request.state, "request_id", None),
        )
        return UTCJSONResponse(content=content, status_code=202)

    from app.services.refresh_session_service import issue_refresh_token

    access_token = create_access_token(str(user.id))
    refresh_token = issue_refresh_token(db, user.id, fingerprint=get_device_fingerprint(request), **_device_details(request))

    logger.info(
        "auth.login: user=%s ip=%s duration_ms=%.3f",
        user.email,
        client_ip,
        (time.monotonic() - start) * 1000,
    )

    data: dict = {"token_type": "bearer"}
    role = getattr(user, "role", None)
    role_value = getattr(role, "value", role)
    if role_value:
        data["user"] = build_current_user_payload(db, user)

    write_audit_log(
        db,
        action="auth.login.success",
        target_type="user",
        target_id=user.email,
        actor_user_id=user.id,
        actor_role=str(role_value) if role_value else "unknown",
        metadata={"ip": client_ip, "method": "password"},
    )
    db.commit()

    content = success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )
    return _staff_cookie_response(content, access_token, refresh_token)


async def _verify_google_token(id_token: str) -> dict:
    # Without our own client id we cannot tell a token made for DDVS from one made for any other website,
    # so a stranger's site could replay a visitor's token here. No client id means no Google sign-in.
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not set up on this server.")
    token_info_url = "https://oauth2.googleapis.com/tokeninfo"
    async with httpx.AsyncClient(timeout=8.0) as client:
        try:
            resp = await client.get(token_info_url, params={"id_token": id_token})
        except httpx.RequestError as exc:
            logger.error("Failed to connect to Google token verification service: %s", exc)
            raise HTTPException(
                status_code=503,
                detail="Unable to verify credentials with Google authentication service at this time.",
            ) from exc
    if resp.status_code != 200:
        logger.warning("Google token verification failed: status=%d body=%s", resp.status_code, resp.text)
        raise HTTPException(status_code=401, detail="Invalid or expired Google token.")
    data = resp.json()
    if data.get("aud") != settings.GOOGLE_CLIENT_ID:
        logger.warning("Google token audience mismatch: expected %s, got %s", settings.GOOGLE_CLIENT_ID, data.get("aud"))
        raise HTTPException(status_code=401, detail="Google token was not issued for this application.")
    email = data.get("email")
    email_verified = str(data.get("email_verified", "")).lower() == "true"
    if not email or not email_verified:
        raise HTTPException(status_code=401, detail="Google account email is not verified.")
    return data


@router.post("/google", response_model=ApiResponse[TokenResponse])
async def google_login(payload: GoogleLoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    token_data = await _verify_google_token(payload.id_token)
    email = token_data.get("email", "")
    normalized_email = email.lower()

    user_inst = (
        db.query(User, Institution)
        .outerjoin(Institution, User.institution_id == Institution.id)
        .filter(User.email == normalized_email)
        .first()
    )
    user, inst = (user_inst if user_inst else (None, None))

    if not user:
        institution = db.query(Institution).filter(Institution.official_email == normalized_email).first()
        if institution and institution.status in (InstitutionStatus.pending, InstitutionStatus.needs_info):
            detail_msg = (
                "Your institution application requires additional information. Please check your email for administrative notes."
                if institution.status == InstitutionStatus.needs_info
                else "Your institution submission is under review. Our admin team will contact you once approval is complete."
            )
            raise HTTPException(status_code=403, detail=detail_msg)
        raise HTTPException(
            status_code=404,
            detail=f"No DDVS account is registered with {normalized_email}. Please contact your institution administrator or register first.",
        )

    if not user.is_active or getattr(user, "deleted_at", None) is not None:
        raise HTTPException(status_code=403, detail="User account is disabled")

    institution_id = getattr(user, "institution_id", None)
    if institution_id:
        if not inst:
            inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if inst and inst.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=403, detail="Your institution has been suspended. Contact DDVS support.")
        if inst and inst.status == InstitutionStatus.archived:
            raise HTTPException(status_code=403, detail="Your institution has been archived. Access is restricted.")

    if getattr(user, "mfa_enabled", False) and getattr(user, "mfa_secret_encrypted", None):
        from app.services.mfa_service import issue_mfa_challenge_token
        challenge_token = issue_mfa_challenge_token(str(user.id))
        content = success_response(
            data={
                "mfa_required": True,
                "mfa_challenge_token": challenge_token,
                "message": "MFA code required. Submit your TOTP code to /api/v1/auth/mfa/verify.",
            },
            request_id=getattr(request.state, "request_id", None),
        )
        return UTCJSONResponse(content=content, status_code=202)

    from app.services.refresh_session_service import issue_refresh_token

    access_token = create_access_token(str(user.id))
    refresh_token = issue_refresh_token(db, user.id, fingerprint=get_device_fingerprint(request), **_device_details(request))

    write_audit_log(
        db,
        action="auth.google_login.success",
        target_type="user",
        target_id=str(user.id),
        actor_user_id=user.id,
        actor_role=getattr(getattr(user, "role", None), "value", "user"),
        metadata={"email": normalized_email, "ip": client_ip},
    )
    db.commit()

    data: dict = {"token_type": "bearer"}
    role = getattr(user, "role", None)
    role_value = getattr(role, "value", role)
    if role_value:
        data["user"] = build_current_user_payload(db, user)

    content = success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )
    return _staff_cookie_response(content, access_token, refresh_token)


@router.post("/refresh")
def refresh_token(payload: RefreshRequest, request: Request, db: Session = Depends(get_db)):
    from app.api.deps import token_issued_before_password_change
    from app.services.refresh_session_service import rotate_refresh_token

    credentials_exception = HTTPException(status_code=401, detail="Invalid or expired refresh token")
    token = payload.refresh_token or request.cookies.get("refresh_token") or ""
    if not token:
        raise credentials_exception
    try:
        from app.core.security import decode_session_token
        data = decode_session_token(token, "refresh")
        if data.get("type") != "refresh":
            raise credentials_exception
        user_id = UUID(data.get("sub"))

        token_fp = data.get("fp")
        current_fp = get_device_fingerprint(request)
        if token_fp and token_fp != current_fp:
            from app.services.refresh_session_service import revoke_presented_refresh
            revoke_presented_refresh(db, data.get("jti"))
            logger.warning("refresh: device fingerprint mismatch for user %s", user_id)
            raise credentials_exception

    except (JWTError, ValueError, TypeError, AttributeError):
        raise credentials_exception from None

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active or getattr(user, "deleted_at", None) is not None:
        raise credentials_exception

    if token_issued_before_password_change(data, user):
        raise credentials_exception

    if user.institution_id:
        inst = db.query(Institution).filter(Institution.id == user.institution_id).first()
        if inst and inst.status in (InstitutionStatus.suspended, InstitutionStatus.archived):
            raise HTTPException(status_code=403, detail="Institution is suspended or archived")

    try:
        new_refresh = rotate_refresh_token(db, user.id, data.get("jti"), fingerprint=get_device_fingerprint(request), **_device_details(request))
    except ValueError:
        raise credentials_exception from None

    access_token = create_access_token(str(user.id))
    content = success_response(
        data={"token_type": "bearer"},
        request_id=getattr(request.state, "request_id", None),
    )
    return _staff_cookie_response(content, access_token, new_refresh)


def _current_family(request: Request, db: Session) -> UUID | None:
    """Which of the person's sign-ins this request belongs to, read from the refresh cookie."""
    from app.core.security import decode_session_token
    from app.services.refresh_session_service import family_of_session

    token = request.cookies.get("refresh_token") or ""
    if not token:
        return None
    try:
        data = decode_session_token(token, "refresh")
    except (JWTError, ValueError, TypeError):
        return None
    return family_of_session(db, data.get("jti")) if data.get("type") == "refresh" else None


@router.get("/sessions")
def list_my_sessions(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """The devices this person is signed in on, so they can spot one they do not recognise."""
    from app.services.refresh_session_service import list_active_sessions

    sessions = list_active_sessions(db, user.id, _current_family(request, db))
    return success_response(data={"sessions": sessions}, request_id=getattr(request.state, "request_id", None))


@router.post("/sessions/revoke-others")
def sign_out_other_sessions(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from app.services.refresh_session_service import revoke_other_sessions

    count = revoke_other_sessions(db, user.id, _current_family(request, db))
    write_audit_log(
        db, action="auth.sessions.revoked_others", target_type="user", target_id=str(user.id),
        actor_user_id=user.id, actor_role=user.role.value, metadata={"devices": count},
    )
    db.commit()
    return success_response(data={"signed_out": count}, request_id=getattr(request.state, "request_id", None))


@router.delete("/sessions/{session_id}")
def sign_out_session(session_id: UUID, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from app.services.refresh_session_service import revoke_one_session

    if not revoke_one_session(db, user.id, session_id):
        raise HTTPException(status_code=404, detail="That session was not found.")
    write_audit_log(
        db, action="auth.session.revoked", target_type="user", target_id=str(user.id),
        actor_user_id=user.id, actor_role=user.role.value, metadata={"session": str(session_id)},
    )
    db.commit()
    return success_response(data={"status": "signed_out"}, request_id=getattr(request.state, "request_id", None))


@router.post("/logout")
def logout(request: Request, db: Session = Depends(get_db)):
    from app.models.refresh_session import RevokedToken

    presented_refresh = request.cookies.get("refresh_token") or ""
    if presented_refresh:
        try:
            from app.core.security import decode_session_token
            data = decode_session_token(presented_refresh, "refresh")
            if data.get("type") == "refresh":
                # Only this device's session. A password change or reset is what ends every session.
                from app.services.refresh_session_service import revoke_presented_refresh
                revoke_presented_refresh(db, data.get("jti"))
        except (JWTError, ValueError, TypeError):
            pass

    # R06: Revoke the current access token JTI to prevent replay
    auth_header = request.headers.get("Authorization", "")
    bearer_access = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
    presented_access = request.cookies.get("access_token") or bearer_access
    if presented_access:
        try:
            from app.core.security import decode_session_token
            access_data = decode_session_token(presented_access, "access")
            access_jti = access_data.get("jti")
            if access_jti:
                exp_ts = access_data.get("exp")
                if exp_ts:
                    exp_dt = datetime.fromtimestamp(exp_ts, tz=timezone.utc).replace(tzinfo=None)
                else:
                    exp_dt = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=1)
                db.add(RevokedToken(jti=access_jti, expires_at=exp_dt))
                db.commit()
        except (JWTError, ValueError, TypeError):
            pass

    content = success_response(
        data={"status": "logged_out"},
        request_id=getattr(request.state, "request_id", None),
    )
    resp = UTCJSONResponse(content=content)
    clear_staff_session_cookies(resp)
    return resp


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different from current password")

    from app.services.refresh_session_service import (
        issue_refresh_token,
        revoke_user_sessions,
    )

    user.password_hash = hash_password(payload.new_password)
    user.password_changed_at = datetime.now(timezone.utc)
    user.must_change_password = False
    db.commit()
    db.refresh(user)
    revoke_user_sessions(db, user.id)
    content = success_response(
        data={
            "status": "password_changed",
            "user": build_current_user_payload(db, user),
        },
        request_id=getattr(request.state, "request_id", None),
    )
    return _staff_cookie_response(
        content,
        create_access_token(str(user.id)),
        issue_refresh_token(db, user.id, fingerprint=get_device_fingerprint(request), **_device_details(request)),
    )


@router.get("/me", response_model=ApiResponse[CurrentUserOut])
def me(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    payload = build_current_user_payload(db, user)
    db.commit()
    return success_response(
        data=payload,
        request_id=getattr(request.state, "request_id", None),
    )


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=10, max_length=512)
    new_password: str = Field(min_length=10, max_length=128)


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    from app.services.password_reset_service import request_password_reset

    client_ip = request.client.host if request.client else "unknown"
    email_key = payload.email.strip().lower()
    if not _forgot_password_limiter.allow_request(f"forgot:{client_ip}") or not _forgot_password_limiter.allow_request(
        f"forgot:{email_key}"
    ):
        raise HTTPException(status_code=429, detail="Too many reset requests. Try again later.")

    request_password_reset(db, payload.email)
    return success_response(
        data={"status": "ok", "message": "If an account exists for that email, a reset link has been sent."},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request, db: Session = Depends(get_db)):
    from app.services.password_reset_service import reset_password_with_token

    reset_password_with_token(db, payload.token, payload.new_password)
    return success_response(
        data={"status": "password_reset", "message": "Password updated. You can sign in now."},
        request_id=getattr(request.state, "request_id", None),
    )


# ---------------------------------------------------------------------------
# MFA Endpoints (R01)
# ---------------------------------------------------------------------------

class MFAVerifyRequest(BaseModel):
    mfa_challenge_token: str = Field(min_length=10)
    code: str = Field(min_length=6, max_length=64)


class MFAConfirmRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class MFADisableRequest(BaseModel):
    current_password: str = Field(min_length=1)


class MFAEnrollRequest(BaseModel):
    current_password: str = Field(min_length=1)


@router.post("/mfa/verify")
def verify_mfa_login(
    payload: MFAVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    from app.services.mfa_service import (
        decode_mfa_challenge_token,
        verify_recovery_code,
        verify_totp_code,
    )
    from app.services.refresh_session_service import issue_refresh_token

    from app.models.refresh_session import RevokedToken

    try:
        token_data = decode_mfa_challenge_token(payload.mfa_challenge_token)
        user_id_str = token_data.get("sub")
        user_id = UUID(user_id_str)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        raise HTTPException(status_code=401, detail="Invalid or expired MFA challenge token") from e

    # A challenge is good for one successful sign-in only.
    challenge_jti = token_data.get("jti")
    if challenge_jti and db.query(RevokedToken).filter(RevokedToken.jti == challenge_jti).first():
        raise HTTPException(status_code=401, detail="Invalid or expired MFA challenge token")

    # Six digits are guessable given enough tries, so wrong codes are counted per account.
    mfa_limiter_key = f"mfa:{user_id}"
    if _login_limiter.is_blocked(mfa_limiter_key):
        raise HTTPException(status_code=429, detail="Too many incorrect codes. Try again in a few minutes.")

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active or getattr(user, "deleted_at", None) is not None:
        raise HTTPException(status_code=401, detail="User not found or inactive")

    if not getattr(user, "mfa_enabled", False) or not getattr(user, "mfa_secret_encrypted", None):
        raise HTTPException(status_code=400, detail="MFA is not enabled for this account")

    totp_valid = verify_totp_code(str(user.id), user.mfa_secret_encrypted, payload.code)
    recovery_valid = False
    if not totp_valid:
        recovery_valid = verify_recovery_code(user, payload.code)
        if recovery_valid:
            db.commit()

    if not totp_valid and not recovery_valid:
        _login_limiter.record_failure(mfa_limiter_key)
        write_audit_log(
            db,
            action="auth.mfa.failed",
            target_type="user",
            target_id=user.email,
            actor_user_id=None,
            actor_role="anonymous",
            metadata={"ip": request.client.host if request.client else "unknown"},
        )
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid verification code or recovery code")

    _login_limiter.record_success(mfa_limiter_key)
    if challenge_jti:
        challenge_exp = token_data.get("exp")
        db.add(RevokedToken(
            jti=challenge_jti,
            expires_at=datetime.fromtimestamp(challenge_exp, tz=timezone.utc).replace(tzinfo=None)
            if challenge_exp else datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=10),
        ))

    access_token = create_access_token(str(user.id))
    refresh_token = issue_refresh_token(db, user.id, fingerprint=get_device_fingerprint(request), **_device_details(request))

    client_ip = request.client.host if request.client else "unknown"
    role_value = getattr(user.role, "value", user.role)
    write_audit_log(
        db,
        action="auth.login.success",
        target_type="user",
        target_id=user.email,
        actor_user_id=user.id,
        actor_role=str(role_value) if role_value else "unknown",
        metadata={
            "ip": client_ip,
            "method": "mfa",
            "mfa_via": "recovery_code" if recovery_valid else "totp",
        },
    )
    db.commit()

    data: dict = {
        "token_type": "bearer",
        "user": build_current_user_payload(db, user),
    }
    content = success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )
    return _staff_cookie_response(content, access_token, refresh_token)


def _qr_png_base64(text: str) -> str:
    import base64

    from app.services.qr import generate_qr_bytes

    return base64.b64encode(generate_qr_bytes(text)).decode("ascii")


def _manual_key(provisioning_uri: str) -> str:
    """The secret in the QR code, in groups of four so it can be typed into an authenticator app."""
    from urllib.parse import parse_qs, urlparse

    secret = (parse_qs(urlparse(provisioning_uri).query).get("secret") or [""])[0]
    return " ".join(secret[i:i + 4] for i in range(0, len(secret), 4))


@router.post("/mfa/enroll")
def enroll_mfa(
    payload: MFAEnrollRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    from app.services.mfa_service import enroll_totp, generate_recovery_codes

    # A stolen session must not be able to start, replace or switch off two-factor sign-in.
    limiter_key = f"mfa-enroll:{user.id}"
    if _login_limiter.is_blocked(limiter_key):
        raise HTTPException(status_code=429, detail="Too many attempts. Try again in a few minutes.")
    if not verify_password(payload.current_password, user.password_hash):
        _login_limiter.record_failure(limiter_key)
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    _login_limiter.record_success(limiter_key)
    if getattr(user, "mfa_enabled", False):
        raise HTTPException(
            status_code=409,
            detail="Two-factor sign-in is already on. Turn it off first if you want to set it up again.",
        )

    plain_codes, hashed_codes = generate_recovery_codes()
    uri, encrypted_secret = enroll_totp(str(user.id), account_label=user.email)

    user.mfa_secret_encrypted = encrypted_secret
    user.mfa_recovery_codes = hashed_codes
    user.mfa_enabled = False
    db.commit()

    return success_response(
        data={
            "provisioning_uri": uri,
            # What a person actually uses: scan the picture, or type the key when the camera is on the same phone.
            "qr_png_base64": _qr_png_base64(uri),
            "manual_key": _manual_key(uri),
            "recovery_codes": plain_codes,
            "message": "Scan the QR code / provisioning URI into your authenticator app, save the recovery codes securely, and confirm with your first code.",
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/mfa/confirm")
def confirm_mfa(
    payload: MFAConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    from app.services.mfa_service import confirm_totp_enrollment

    if not getattr(user, "mfa_secret_encrypted", None):
        raise HTTPException(status_code=400, detail="MFA enrollment has not been initiated")

    if not confirm_totp_enrollment(str(user.id), user.mfa_secret_encrypted, payload.code):
        raise HTTPException(status_code=400, detail="Invalid TOTP code. Check your authenticator app and system clock.")

    user.mfa_enabled = True
    db.commit()

    return success_response(
        data={
            "status": "mfa_enabled",
            "message": "Two-factor authentication has been successfully enabled for your account.",
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.delete("/mfa/enroll")
def disable_mfa(
    payload: MFADisableRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is required to disable MFA")

    user.mfa_enabled = False
    user.mfa_secret_encrypted = None
    user.mfa_recovery_codes = None
    db.commit()

    return success_response(
        data={
            "status": "mfa_disabled",
            "message": "Two-factor authentication has been disabled.",
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/mfa/status")
def mfa_status(
    request: Request,
    user: User = Depends(get_current_user),
):
    return success_response(
        data={
            "mfa_enabled": bool(getattr(user, "mfa_enabled", False)),
            "recovery_codes_remaining": len(getattr(user, "mfa_recovery_codes", None) or []),
        },
        request_id=getattr(request.state, "request_id", None),
    )
