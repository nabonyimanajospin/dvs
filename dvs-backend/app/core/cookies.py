"""Shared browser session cookie helpers.

Staff and student portals used to copy the same secure/CSRF cookie flags in two files.
Keep cookie *names* unchanged so existing browsers and CSRF middleware keep working.
"""
from __future__ import annotations

import secrets

from fastapi.responses import Response

from app.core.config import settings

PROOF_ACCESS_COOKIE = "dvs_proof_token"


def set_proof_access_cookies(response: Response, document_id: str, token: str) -> None:
    """Scope short lived proof access to the PDF and dispute routes for one document."""
    from urllib.parse import quote

    encoded_id = quote(document_id, safe="")
    paths = (
        f"/api/v1/verification/{encoded_id}/pdf",
        f"/api/v1/documents/{encoded_id}/dispute",
    )
    for path in paths:
        response.set_cookie(
            PROOF_ACCESS_COOKIE,
            token,
            max_age=settings.OTP_CODE_TTL_SECONDS,
            httponly=True,
            secure=cookies_are_secure(),
            samesite="strict",
            path=path,
        )


def cookies_are_secure() -> bool:
    return bool(settings.ENV and settings.ENV.lower() == "production")


def get_cookie_domain() -> str | None:
    domain = getattr(settings, "COOKIE_DOMAIN", "").strip()
    return domain if domain else None


def attach_csrf_cookie(response: Response, cookie_name: str = "csrf_token") -> None:
    secure = cookies_are_secure()
    response.set_cookie(
        cookie_name,
        secrets.token_urlsafe(32),
        httponly=False,
        # SameSite=strict in production prevents CSRF via cross-site requests
        samesite="strict" if secure else "lax",
        secure=secure,
        domain=get_cookie_domain(),
        path="/",
        # CSRF token lifetime matches the access token so it never outlives the session
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


def set_staff_session_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    secure = cookies_are_secure()
    domain = get_cookie_domain()
    samesite = "strict" if secure else "lax"

    response.set_cookie(
        "access_token",
        access_token,
        httponly=True,
        samesite=samesite,
        secure=secure,
        domain=domain,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    if refresh_token:
        # Scope refresh token to the refresh endpoint only — limits exposure surface
        response.set_cookie(
            "refresh_token",
            refresh_token,
            httponly=True,
            samesite=samesite,
            secure=secure,
            domain=domain,
            max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
            path="/api/v1/auth",
        )
    attach_csrf_cookie(response, cookie_name="csrf_token")


def clear_staff_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    domain = get_cookie_domain()
    samesite = "strict" if secure else "lax"
    response.delete_cookie("access_token", path="/", domain=domain, httponly=True, samesite=samesite, secure=secure)
    # Must match the scoped path used when setting
    response.delete_cookie("refresh_token", path="/api/v1/auth", domain=domain, httponly=True, samesite=samesite, secure=secure)
    # R07: Delete only the staff CSRF cookie; do NOT delete csrf_token_holder.
    response.delete_cookie("csrf_token", path="/", domain=domain, httponly=False, samesite=samesite, secure=secure)


def set_student_session_cookies(response: Response, student_token: str) -> None:
    secure = cookies_are_secure()
    domain = get_cookie_domain()
    samesite = "strict" if secure else "lax"
    response.set_cookie(
        "student_access_token",
        student_token,
        httponly=True,
        samesite=samesite,
        secure=secure,
        domain=domain,
        max_age=30 * 24 * 3600,
        path="/",
    )
    response.headers["X-Session-Type"] = "student"
    # R07: Holder portal uses a separate CSRF cookie to avoid stomping the staff csrf_token.
    attach_csrf_cookie(response, cookie_name="csrf_token_holder")


def clear_student_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    domain = get_cookie_domain()
    samesite = "strict" if secure else "lax"
    response.delete_cookie("student_access_token", path="/", domain=domain, httponly=True, samesite=samesite, secure=secure)
    # R07: Delete only the holder CSRF cookie; do NOT delete staff csrf_token.
    response.delete_cookie("csrf_token_holder", path="/", domain=domain, httponly=False, samesite=samesite, secure=secure)
