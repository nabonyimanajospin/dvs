import hmac

from fastapi import Request
from fastapi.responses import JSONResponse


# Paths that must be exempt from CSRF — these are called before a session exists
_CSRF_EXEMPT_PATHS = {
    "/api/v1/auth/login",
    "/api/v1/auth/google",
    "/api/v1/auth/mfa/verify",
    "/api/v1/auth/forgot-password",
    "/api/v1/auth/reset-password",
    "/api/v1/auth/refresh",
    "/api/v1/auth/logout",
    "/api/v1/student-portal/otp/request",
    "/api/v1/student-portal/otp/verify",
    "/api/v1/webhooks/stripe",
}


async def validate_csrf(request: Request, call_next):
    # Skip CSRF for safe methods
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return await call_next(request)

    # Skip CSRF for login/refresh — no session cookie exists yet
    if request.url.path in _CSRF_EXEMPT_PATHS:
        return await call_next(request)

    # Match the authentication dependency: only Bearer credentials override cookies.
    # Refresh and logout authenticate with refresh cookies even with a Bearer header.
    authorization = request.headers.get("authorization", "")
    if authorization.lower().startswith("bearer ") and request.url.path not in {
        "/api/v1/auth/refresh", "/api/v1/auth/logout",
    }:
        return await call_next(request)

    # R07: Use separate CSRF cookie for holder vs staff portal
    is_holder_request = request.url.path.startswith("/api/v1/student-portal")
    cookie_token = (
        request.cookies.get("csrf_token_holder")
        if is_holder_request
        else request.cookies.get("csrf_token")
    )
    has_session = bool(
        request.cookies.get("access_token")
        or request.cookies.get("student_access_token")
        or request.cookies.get("refresh_token")
    )
    if not cookie_token:
        if has_session:
            return JSONResponse(
                status_code=403,
                content={
                    "success": False,
                    "data": None,
                    "error": {"message": "CSRF token missing", "code": "CSRF_INVALID"},
                    "request_id": None,
                },
            )
        return await call_next(request)

    # Enforce double-submit: X-CSRF-Token header must match the cookie value
    header_token = request.headers.get("x-csrf-token")
    if not header_token or not hmac.compare_digest(cookie_token.encode(), header_token.encode()):
        return JSONResponse(
            status_code=403,
            content={
                "success": False,
                "data": None,
                "error": {"message": "CSRF token missing or invalid", "code": "CSRF_INVALID"},
                "request_id": None,
            },
        )

    return await call_next(request)
