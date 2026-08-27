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
        samesite="lax",
        secure=cookies_are_secure(),
        path="/",
    )


def set_staff_session_cookies(
    response: Response,
    access_token: str,
    refresh_token: str | None = None,
) -> None:
    secure = cookies_are_secure()
    response.set_cookie(
        "access_token",
        access_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    if refresh_token:
        response.set_cookie(
            "refresh_token",
            refresh_token,
            httponly=True,
            samesite="lax",
            secure=secure,
            max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600,
            path="/",
        )
    attach_csrf_cookie(response)


def clear_staff_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    response.delete_cookie("access_token", path="/", httponly=True, samesite="lax", secure=secure)
    response.delete_cookie("refresh_token", path="/", httponly=True, samesite="lax", secure=secure)
    response.delete_cookie("csrf_token", path="/", httponly=False, samesite="lax", secure=secure)


def set_student_session_cookies(response: Response, student_token: str) -> None:
    secure = cookies_are_secure()
    response.set_cookie(
        "student_access_token",
        student_token,
        httponly=True,
        samesite="lax",
        secure=secure,
        max_age=30 * 24 * 3600,
        path="/",
    )
    attach_csrf_cookie(response)


def clear_student_session_cookies(response: Response) -> None:
    secure = cookies_are_secure()
    response.delete_cookie("student_access_token", path="/", httponly=True, samesite="lax", secure=secure)
    response.delete_cookie("csrf_token", path="/", httponly=False, samesite="lax", secure=secure)
