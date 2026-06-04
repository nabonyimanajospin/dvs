from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import FileResponse
from pathlib import Path
from urllib.parse import quote
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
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


@router.get("/public/stats")
def public_stats(db: Session = Depends(get_db)):
    """Public aggregate counts shown on the landing page. No auth required."""
    from app.models.institution import Institution
    from app.models.enums import InstitutionStatus, DocumentStatus
    from app.models.logs import VerificationLog

    institutions = db.query(Institution).filter(
        Institution.status == InstitutionStatus.approved
    ).count()
    documents = db.query(Document).filter(
        Document.status == DocumentStatus.active
    ).count()
    verifications = db.query(VerificationLog).count()

    return success_response(data={
        "institutions": institutions,
        "documents": documents,
        "verifications": verifications,
    })


# ── Static suffixed routes MUST be declared before the bare /:path catch-all ──
# If /{public_document_id:path} is declared first, FastAPI will match
# /{id}/qr and /{id}/pdf against it, causing phantom verification log writes.

@router.get("/{public_document_id:path}/qr")
def get_dynamic_qr(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    import re
    from fastapi import HTTPException
    from app.services.qr import generate_qr_bytes
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_document_id, safe='')}"
    qr_data = generate_qr_bytes(verify_url)
    return Response(content=qr_data, media_type="image/png")


@router.get("/{public_document_id:path}/pdf")
def public_pdf(
    public_document_id: str,
    db: Session = Depends(get_db),
):
    """Serve the stamped PDF publicly — only if institution allows it."""
    import re
    from fastapi import HTTPException
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id
    ).first()
    if not row or not row.stamped_pdf_key:
        raise HTTPException(status_code=404, detail="No PDF available")
    if not getattr(row.institution, "allow_public_pdf", True):
        raise HTTPException(status_code=403, detail="This institution has restricted public PDF access")
    storage_dir = Path(settings.STAMPED_DIR).resolve()
    file_path = (storage_dir / row.stamped_pdf_key).resolve()
    if not str(file_path).startswith(str(storage_dir)) or not file_path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(
        path=str(file_path),
        media_type="application/pdf",
        filename=f"{public_document_id}_official.pdf",
    )


@router.get("/{public_document_id:path}", response_model=ApiResponse[VerificationResponse])
def verify_document(
    public_document_id: str,
    request: Request,
    pin: str | None = None,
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
        pin=pin,
    )
    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
