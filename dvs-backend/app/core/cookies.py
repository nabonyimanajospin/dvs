"""Shared browser session cookie helpers.

Staff and student portals used to copy the same secure/CSRF cookie flags in two files.
Keep cookie *names* unchanged so existing browsers and CSRF middleware keep working.
"""
from __future__ import annotations

import secrets

from fastapi.responses import Response

from app.core.config import settings


def cookies_are_secure() -> bool:
    return bool(settings.ENV and settings.ENV.lower() == "production")


def attach_csrf_cookie(response: Response) -> None:
    response.set_cookie(
        "csrf_token",
        secrets.token_urlsafe(32),
        httponly=False,
        # SECURITY: Use 'strict' in production to prevent CSRF via cross-site requests
        samesite="strict" if cookies_are_secure() else "lax",
        secure=cookies_are_secure(),
        path="/",
    )


def set_staff_session_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    secure = cookies_are_secure()
    # SECURITY: Use 'strict' in production for sensitive auth cookies
    samesite = "strict" if secure else "lax"
    
    response.set_cookie(
        "access_token",
        access_token,
        httponly=True,
        samesite=samesite,
        secure=secure,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    if refresh_token:
        response.set_cookie(
            "refresh_token",
            refresh_token,
            httponly=True,
            samesite=samesite,
            secure=secure,
            max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
            path="/",
        )
    attach_csrf_cookie(response)


def clear_staff_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    samesite = "strict" if secure else "lax"
    response.delete_cookie("access_token", path="/", httponly=True, samesite=samesite, secure=secure)
    response.delete_cookie("refresh_token", path="/", httponly=True, samesite=samesite, secure=secure)
    response.delete_cookie("csrf_token", path="/", httponly=False, samesite=samesite, secure=secure)


def set_student_session_cookies(response: Response, student_token: str) -> None:
    """Set the student portal session cookie and attach a session-type discriminator header.

    SESSION ROUTING (A03): The 'X-Session-Type: student' header tells the frontend
    that this session must be renewed via the OTP flow (/student/otp/request) and
    not via the staff /auth/refresh endpoint.  Without this signal the frontend has
    no reliable way to distinguish a student session from a staff session when an
    access token expires, leading to confusing 401 loops.

    Expose this header in the CORS 'expose_headers' list so browser JS can read it.
    """
    secure = cookies_are_secure()
    samesite = "strict" if secure else "lax"
    response.set_cookie(
        "student_access_token",
        student_token,
        httponly=True,
        samesite=samesite,
        secure=secure,
        max_age=30 * 24 * 3600,
        path="/",
    )
    response.headers["X-Session-Type"] = "student"
    attach_csrf_cookie(response)



def clear_student_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    samesite = "strict" if secure else "lax"
    response.delete_cookie("student_access_token", path="/", httponly=True, samesite=samesite, secure=secure)
    response.delete_cookie("csrf_token", path="/", httponly=False, samesite=samesite, secure=secure)
