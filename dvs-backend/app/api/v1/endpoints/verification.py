from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.schemas.common import ApiResponse
from app.schemas.document import VerificationResponse
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.services.verification_service import verify_document_and_log

router = APIRouter()
_rate_limiter = (
    RedisRateLimiter(max_requests=45, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=45, window_seconds=60)
)


@router.get("/{public_document_id:path}", response_model=ApiResponse[VerificationResponse])
def verify_document(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")

    if not _rate_limiter.allow_request(client_ip):
        return success_response(
            data={
                "status": "RATE_LIMITED",
                "reason": "Too many requests. Try again in one minute.",
                "public_document_id": public_document_id,
            },
            request_id=getattr(request.state, "request_id", None),
        )

    result = verify_document_and_log(
        db=db,
        public_document_id=public_document_id,
        requester_ip=client_ip,
        user_agent=user_agent,
    )
    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
