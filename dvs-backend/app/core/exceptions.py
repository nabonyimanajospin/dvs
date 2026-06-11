import logging

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.core.responses import error_response

logger = logging.getLogger(__name__)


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


async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    payload = error_response(
        message="Validation failed",
        code="VALIDATION_ERROR",
        request_id=request_id,
    )
    payload["error"]["details"] = exc.errors()
    return JSONResponse(status_code=422, content=payload)
