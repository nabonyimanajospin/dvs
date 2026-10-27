from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.responses import error_response
from app.services import maintenance


async def maintenance_gate(request: Request, call_next):
    """While maintenance mode is on, answer changes by institutions and holders with a clear 503."""
    prefix = settings.API_PREFIX
    path = request.url.path
    if request.method not in ("GET", "HEAD", "OPTIONS") and path.startswith(prefix + "/"):
        if maintenance.is_paused(request.method, path[len(prefix):]):
            state = await run_in_threadpool(maintenance.get_state)
            if state["enabled"]:
                return JSONResponse(
                    status_code=503,
                    content=error_response(maintenance.public_message(state), "MAINTENANCE", getattr(request.state, "request_id", None)),
                    headers={"Retry-After": "300"},
                )
    return await call_next(request)
