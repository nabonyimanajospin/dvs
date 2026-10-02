import uuid

from fastapi import Request

from app.core.logging_config import request_id_var


async def attach_request_id(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
    request.state.request_id = request_id
    # Bind to context var so all log records emitted during this request
    # automatically include the request_id field.
    token = request_id_var.set(request_id)
    try:
        response = await call_next(request)
    finally:
        request_id_var.reset(token)
    response.headers["x-request-id"] = request_id
    return response
