from fastapi import Request
from fastapi.responses import JSONResponse


async def validate_csrf(request: Request, call_next):
    # Skip CSRF for safe methods
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return await call_next(request)

    # If Authorization header present, assume API client and skip CSRF
    if request.headers.get("authorization"):
        return await call_next(request)

    # If no csrf_token cookie exists, the request is from an API client
    # (not a browser cookie session) — skip CSRF check entirely.
    cookie_token = request.cookies.get("csrf_token")
    if not cookie_token:
        return await call_next(request)

    # Enforce double-submit: X-CSRF-Token header must match the cookie value
    header_token = request.headers.get("x-csrf-token")
    if not header_token or cookie_token != header_token:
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
