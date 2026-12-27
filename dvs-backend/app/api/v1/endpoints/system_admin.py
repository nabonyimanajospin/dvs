"""The platform administrator's System screen: health, backups, integrations, security policy, maintenance mode."""
from datetime import datetime, timezone

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.api.v1.endpoints.admin import _email_delivery_counts
from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.api_key import ApiKey
from app.models.enums import UserRole
from app.models.user import User
from app.services import api_keys, maintenance, watchdog
from app.services import system_settings as store
from app.services.audit import write_audit_log
from app.services.readiness import collect_checks, overall_status

router = APIRouter()

SuperAdmin = Depends(require_roles(UserRole.super_admin))


def _backup_block(db: Session) -> dict:
    saved = store.get_setting(db, store.BACKUP)
    last = saved.get("last_success_at")
    state = "never"
    age_hours = None
    if last:
        age_hours = round((datetime.now(timezone.utc).replace(tzinfo=None) - datetime.fromisoformat(last)).total_seconds() / 3600, 1)
        state = "ok" if age_hours <= settings.BACKUP_MAX_AGE_HOURS else "stale"
    return {
        "state": state, "last_success_at": last, "age_hours": age_hours, "stamp": saved.get("stamp") or None,
        "max_age_hours": settings.BACKUP_MAX_AGE_HOURS, "reporting_enabled": bool(settings.METRICS_TOKEN),
    }


def _no_mail_server_text() -> str:
    if settings.ENV.strip().lower() == "development":
        return "Email is not set up: messages are shown in the server's terminal instead of being sent (development only)."
    return "Email is not set up: nothing is being sent, so holders cannot receive sign-in codes."


def _integrations() -> list[dict]:
    """What is connected, never the secrets themselves."""
    smtp = bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)
    stripe = bool(settings.STRIPE_SECRET_KEY)
    return [
        {"name": "Email (SMTP)", "connected": smtp, "detail": settings.SMTP_HOST if smtp else _no_mail_server_text()},
        {"name": "Document storage", "connected": True, "detail": "S3-compatible bucket" if settings.MINIO_ENDPOINT else "A folder on the server (fine for testing, not for production)"},
        {"name": "Redis", "connected": bool(settings.REDIS_URL), "detail": "Sign-in limits and one-time codes" if settings.REDIS_URL else "Not set up: limits are kept in memory and lost on restart."},
        {"name": "Card payments (Stripe)", "connected": stripe, "detail": ("Charging is on" if settings.BILLING_CHARGES_ENABLED else "Connected, charging is off") if stripe else "Not set up: payments are recorded by hand."},
        {"name": "Sign in with Google", "connected": bool(settings.GOOGLE_CLIENT_ID), "detail": "Available on the sign-in page" if settings.GOOGLE_CLIENT_ID else "Not set up"},
        {"name": "Error tracking (Sentry)", "connected": bool(settings.SENTRY_DSN), "detail": "Errors are reported" if settings.SENTRY_DSN else "Not set up"},
        {"name": "Alerts", "connected": bool(watchdog.alert_recipients()), "detail": ", ".join(watchdog.alert_recipients()) + (" and a webhook" if settings.ALERT_WEBHOOK_URL else "")},
    ]


def _security_policy() -> list[dict]:
    from app.api.v1.endpoints import auth as auth_module

    production = settings.ENV == "production"
    limiter = getattr(auth_module, "_login_limiter", None)
    attempts = getattr(limiter, "_max_attempts", 5)
    return [
        {"name": "Environment", "value": settings.ENV.capitalize(), "good": production},
        {"name": "Two-step sign-in for administrators", "value": "Required" if settings.REQUIRE_SUPER_ADMIN_MFA else "Optional", "good": settings.REQUIRE_SUPER_ADMIN_MFA},
        {"name": "Session length", "value": f"{settings.ACCESS_TOKEN_EXPIRE_MINUTES} minutes, renewed for up to {settings.REFRESH_TOKEN_EXPIRE_DAYS} days", "good": True},
        {"name": "Password rule", "value": "At least 10 characters", "good": True},
        {"name": "Wrong-password limit", "value": f"{attempts} wrong attempts block that address for 10 minutes; {auth_module._DB_LOCKOUT_MAX_ATTEMPTS} lock the account for {auth_module._DB_LOCKOUT_MINUTES} minutes", "good": True},
        {"name": "Session tokens", "value": "RS256 (asymmetric keys)" if settings.JWT_PRIVATE_KEY else "HS256 (shared secret)", "good": bool(settings.JWT_PRIVATE_KEY)},
        {"name": "Document signatures", "value": "Ed25519, one key per institution", "good": True},
        {"name": "Audit log", "value": "Hash-chained, with a daily external anchor", "good": True},
        {"name": "Request forgery protection (CSRF)", "value": "On for every change made from a browser", "good": True},
        {"name": "Allowed website addresses (CORS)", "value": f"{len(settings.CORS_ORIGINS)} address(es)", "good": True},
        {"name": "API documentation pages", "value": "Hidden" if production else "Visible (development only)", "good": production},
    ]


@router.get("")
def system_overview(request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    checks = collect_checks()
    return success_response(
        data={
            "health": {"status": overall_status(checks), "checks": checks},
            "watchdog": watchdog.current_status(db),
            "maintenance": maintenance.get_state(),
            "backup": _backup_block(db),
            "emails": _email_delivery_counts(db),
            "integrations": _integrations(),
            "security_policy": _security_policy(),
            "app": {"name": settings.APP_NAME, "environment": settings.ENV},
        },
        request_id=getattr(request.state, "request_id", None),
    )


class MaintenanceChange(BaseModel):
    enabled: bool
    message: str = Field(default="", max_length=maintenance.MAX_MESSAGE_LENGTH)


@router.post("/maintenance")
def change_maintenance(payload: MaintenanceChange, request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    state = maintenance.set_state(db, payload.enabled, payload.message, actor.id)
    write_audit_log(
        db, action="system.maintenance_on" if state["enabled"] else "system.maintenance_off", target_type="system", target_id="maintenance",
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"message": state["message"]},
    )
    db.commit()
    return success_response(data=state, request_id=getattr(request.state, "request_id", None))


@router.post("/checks/run")
def run_checks_now(request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    """Look for problems right now instead of waiting for the next scheduled run."""
    summary = watchdog.run_watchdog(db)
    return success_response(data={"summary": summary, "watchdog": watchdog.current_status(db)}, request_id=getattr(request.state, "request_id", None))



def _key_out(row: ApiKey) -> dict:
    """Never the key and never its hash: only what a person needs to recognise and manage it."""
    return {
        "id": str(row.id), "name": row.name, "prefix": row.prefix, "uses": row.uses, "active": row.revoked_at is None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
        "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
    }


class KeyCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


@router.get("/api-keys")
def list_api_keys(request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    rows = db.query(ApiKey).order_by(ApiKey.created_at.desc()).all()
    return success_response(
        data={"keys": [_key_out(row) for row in rows], "per_key_requests_per_minute": api_keys.PER_KEY_REQUESTS_PER_MINUTE},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/api-keys")
def create_api_key(payload: KeyCreate, request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    try:
        row, key = api_keys.create_key(db, payload.name, actor.id)
    except api_keys.KeyError_ as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    write_audit_log(
        db, action="api_key.created", target_type="api_key", target_id=str(row.id),
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"name": row.name, "prefix": row.prefix},
    )
    db.commit()
    # The only time the key itself is ever shown.
    return success_response(data={**_key_out(row), "key": key}, request_id=getattr(request.state, "request_id", None))


@router.delete("/api-keys/{key_id}")
def revoke_api_key(key_id: UUID, request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    row = api_keys.revoke(db, key_id)
    if row is None:
        raise HTTPException(status_code=404, detail="That key was not found.")
    write_audit_log(
        db, action="api_key.revoked", target_type="api_key", target_id=str(row.id),
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"name": row.name, "prefix": row.prefix},
    )
    db.commit()
    return success_response(data=_key_out(row), request_id=getattr(request.state, "request_id", None))


_TEST_EMAIL_COOLDOWN_SECONDS = 20
_last_test_email: dict[str, float] = {}


def _plain_mail_problem(error: Exception) -> str:
    """What went wrong, in words an operator can act on. Never the password and never a stack trace."""
    import smtplib
    import socket

    host = f"{settings.SMTP_HOST}:{settings.SMTP_PORT}"
    if isinstance(error, smtplib.SMTPAuthenticationError):
        return "The mail server rejected the username or password. Check SMTP_USER and SMTP_PASSWORD."
    if isinstance(error, (smtplib.SMTPConnectError, ConnectionRefusedError, socket.gaierror)):
        return f"Could not reach the mail server at {host}. Check SMTP_HOST and SMTP_PORT, and that the server allows outgoing mail."
    if isinstance(error, (TimeoutError, socket.timeout)):
        return f"The mail server at {host} did not answer in time. A firewall or the wrong port is the usual cause."
    if isinstance(error, smtplib.SMTPRecipientsRefused):
        return "The mail server refused the recipient address."
    if isinstance(error, smtplib.SMTPSenderRefused):
        return "The mail server refused the sender address. SMTP_FROM must be an address your provider allows."
    return "The mail server did not accept the message. Check the server log for the exact reason."


@router.post("/test-email")
def send_test_email(request: Request, db: Session = Depends(get_db), actor: User = SuperAdmin):
    """Send one email to the signed-in administrator, so a wrong mail setting shows up now and not at the first one-time code."""
    import time

    from app.services import email_service

    now = time.monotonic()
    if now - _last_test_email.get(str(actor.id), 0.0) < _TEST_EMAIL_COOLDOWN_SECONDS:
        raise HTTPException(status_code=429, detail="A test email was just sent. Wait a few seconds and try again.")
    _last_test_email[str(actor.id)] = now

    if not email_service._smtp_configured():
        return success_response(
            data={"sent": False, "configured": False, "message": f"{_no_mail_server_text()} Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD on the server."},
            request_id=getattr(request.state, "request_id", None),
        )
    ok, message = True, f"A test email was sent to {actor.email}. If it does not arrive within a minute, check the spam folder and your provider's sending limits."
    try:
        email_service._send_email(
            actor.email,
            "DDVS test email",
            "<p>This is a test email from the DDVS System screen. If you can read this, email sending works.</p>",
        )
    except Exception as error:  # noqa: BLE001 - the reason is turned into a plain sentence below
        ok, message = False, _plain_mail_problem(error)
    write_audit_log(
        db, action="system.test_email", target_type="system", target_id="smtp",
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"ok": ok},
    )
    db.commit()
    return success_response(data={"sent": ok, "configured": True, "message": message}, request_id=getattr(request.state, "request_id", None))
