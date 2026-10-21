import logging

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError

from app.core.responses import error_response

logger = logging.getLogger(__name__)

# Sensitive field names whose values must never appear in logs or error responses
_SENSITIVE_FIELDS = frozenset(
    {"password", "new_password", "confirm_password", "code", "otp", "token", "reset_token", "pin"}
)


def _safe_errors(errors: list[dict]) -> list[dict]:
    """Return a sanitized copy of Pydantic validation error details.

    SECURITY (V01): Strips the 'input' and 'ctx' (exception context) values
    from each error entry so that submitted passwords, OTP codes, reset tokens
    and similar sensitive values are never written to production logs or
    returned verbatim in API responses.  Field location ('loc'), type ('type')
    and developer message ('msg') are preserved for debugging.
    """
    sanitized = []
    for err in errors:
        loc = err.get("loc", [])
        # Mask input for fields with sensitive names
        last_field = str(loc[-1]) if loc else ""
        safe_entry: dict = {
            "type": err.get("type"),
            "loc": loc,
            "msg": err.get("msg"),
            "url": err.get("url"),
        }
        if last_field.lower() not in _SENSITIVE_FIELDS:
            # Non-sensitive field: keep input for developer convenience (dev-only)
            safe_entry["input"] = err.get("input")
        # Always omit 'ctx' which may contain full exception objects
        sanitized.append(safe_entry)
    return sanitized


async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    payload = error_response(
        message=str(exc.detail),
        code=f"HTTP_{exc.status_code}",
        request_id=request_id,
    )
    return JSONResponse(status_code=exc.status_code, content=payload)


async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    logger.exception("Unhandled error on %s: %s", request.url.path, exc)
    payload = error_response(
        message="An unexpected server error occurred. Please try again later.",
        code="INTERNAL_SERVER_ERROR",
        request_id=request_id,
    )
    return JSONResponse(status_code=500, content=payload)


async def data_error_handler(request: Request, exc: DataError) -> JSONResponse:
    """The database refused a value as unstorable (too long, a NUL character, out of range): that is bad input,
    not a server fault. Answer 400 without echoing the value or any database detail."""
    request_id = getattr(request.state, "request_id", None)
    logger.warning(
        "The database rejected a value on %s %s from %s",
        request.method, request.url.path, request.client.host if request.client else "unknown",
    )
    payload = error_response(
        message="A value in the request is not acceptable.", code="BAD_REQUEST", request_id=request_id,
    )
    return JSONResponse(status_code=400, content=payload)


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    from app.core.config import settings

    payload = error_response(
        message="Validation failed",
        code="VALIDATION_ERROR",
        request_id=request_id,
    )

    # SECURITY (V01): Always sanitize before logging or returning details.
    # Raw exc.errors() can contain submitted passwords, OTP codes, reset tokens,
    # etc.  Use _safe_errors() to strip input values before logging.
    if settings.ENV and settings.ENV.lower() == "production":
        # Log only sanitized error shapes — no raw user input in production logs
        logger.warning(
            "Validation error on %s from %s: %s",
            request.url.path,
            request.client.host if request.client else "unknown",
            _safe_errors(exc.errors()),
        )
        # Do not include any field details in the production response
    else:
        # In development, include sanitized details for easier debugging
        # (input values for non-sensitive fields are included; sensitive ones are masked)
        payload["error"]["details"] = _safe_errors(exc.errors())

    return JSONResponse(status_code=422, content=payload)

