import secrets
from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, File, UploadFile
from urllib.parse import quote
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import DocumentStatus
from app.schemas.common import ApiResponse
from app.schemas.document import VerificationResponse
from app.services.email_service import send_document_otp_code
from app.services.otp_service import (
    generate_otp_code,
    store_otp_code,
    validate_otp_code,
    validate_proof_access_token,
)
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.services.storage import storage
from app.services.verification_service import document_requires_proof_unlock, verify_document_and_log

router = APIRouter()
_rate_limiter = (
    RedisRateLimiter(max_requests=45, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=45, window_seconds=60)
)

_otp_request_limiter = (
    RedisRateLimiter(max_requests=3, window_seconds=settings.OTP_CODE_TTL_SECONDS)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=3, window_seconds=settings.OTP_CODE_TTL_SECONDS)
)

_otp_verify_limiter = (
    RedisRateLimiter(max_requests=5, window_seconds=300)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=5, window_seconds=300)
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


@router.get("/public/institutions")
def public_institutions(db: Session = Depends(get_db)):
    """Public list of approved institutions shown on the landing page and /institutions directory."""
    from app.models.institution import Institution
    from app.models.enums import InstitutionStatus

    rows = (
        db.query(Institution)
        .filter(Institution.status == InstitutionStatus.approved)
        .order_by(Institution.name.asc())
        .all()
    )
    return success_response(data=[
        {
            "name": r.name,
            "code": r.code,
            "website": r.website,
            "logo_url": r.logo_url,
            "holder_label": r.holder_label,
        }
        for r in rows
    ])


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
    token: str | None = None,
    db: Session = Depends(get_db),
):
    """Serve the stamped PDF only when public policy and proof access allow it."""
    import re
    from fastapi import HTTPException
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id
    ).first()
    if not row or not row.stamped_pdf_key:
        raise HTTPException(status_code=404, detail="No PDF available")
    if row.status != DocumentStatus.active:
        raise HTTPException(status_code=404, detail="No PDF available")
    if not getattr(row.institution, "allow_public_pdf", True):
        raise HTTPException(status_code=403, detail="This institution has restricted public PDF access")
    if document_requires_proof_unlock(row) and not validate_proof_access_token(public_document_id, token):
        raise HTTPException(status_code=403, detail="Proof access requires a valid one-time verification code.")

    # Serve through storage abstraction — works for both local and MinIO/S3
    try:
        pdf_bytes = storage().read(f"stamped/{row.stamped_pdf_key}")
    except Exception:
        raise HTTPException(status_code=404, detail="File not found")

    from fastapi.responses import Response as _Response
    return _Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{public_document_id}_official.pdf"'},
    )


@router.post("/{public_document_id:path}/otp/request")
def request_document_otp(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    if not _otp_request_limiter.allow_request(f"{client_ip}:{public_document_id}"):
        raise HTTPException(status_code=429, detail="Too many OTP requests. Try again later.")

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row or row.status not in {DocumentStatus.active, DocumentStatus.revoked}:
        raise HTTPException(status_code=404, detail="Document not found or not available for OTP verification.")

    # Use holder_email directly if set, otherwise fall back to student email
    otp_email = getattr(row, "holder_email", None) or (
        getattr(row.student, "email", None) if row.student else None
    )
    if not otp_email:
        raise HTTPException(
            status_code=400,
            detail="This document has no registered email for OTP verification. Contact the issuing institution.",
        )

    # Recipient email-based rate limiting to prevent spamming a single inbox
    if not _otp_request_limiter.allow_request(f"email:{otp_email}"):
        raise HTTPException(
            status_code=429,
            detail="Too many verification codes requested for this email. Please wait before trying again.",
        )

    otp_code = generate_otp_code()
    # Use a unique challenge key per request to prevent overwrite races.
    # The challenge_id is returned to the client and must be submitted with the code.
    challenge_id = secrets.token_urlsafe(16)
    store_otp_code(f"{public_document_id}:{challenge_id}", otp_code)

    def _send_otp_email() -> None:
        try:
            send_document_otp_code(otp_email, public_document_id, otp_code)
        except Exception:
            pass

    import threading
    threading.Thread(target=_send_otp_email, daemon=True).start()

    return success_response(data={"otp_requested": True, "challenge_id": challenge_id}, request_id=getattr(request.state, "request_id", None))


@router.post("/{public_document_id:path}/otp/verify")
def verify_document_otp(
    public_document_id: str,
    request: Request,
    code: str = Body(..., min_length=6, max_length=6, embed=True),
    challenge_id: str | None = Body(default=None, embed=True),
    db: Session = Depends(get_db),
):

    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")

    if not _otp_verify_limiter.allow_request(f"{client_ip}:{public_document_id}"):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Try again later.")

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    otp_email = getattr(row, "holder_email", None) or (
        getattr(row.student, "email", None) if row.student else None
    )
    if not otp_email:
        raise HTTPException(
            status_code=400,
            detail="OTP verification is unavailable for this document.",
        )

    # Use challenge_id-scoped key if provided, fall back to legacy key for backward compat
    otp_key = f"{public_document_id}:{challenge_id}" if challenge_id else public_document_id
    if not validate_otp_code(otp_key, code):
        raise HTTPException(status_code=400, detail="Invalid or expired verification code.")

    result = verify_document_and_log(
        db=db,
        public_document_id=public_document_id,
        requester_ip=client_ip,
        user_agent=user_agent,
        otp_unlocked=True,
    )
    return success_response(data=result, request_id=getattr(request.state, "request_id", None))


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


@router.post("/verify-file")
async def verify_file(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    import hashlib
    contents = await file.read()
    computed_hash = hashlib.sha256(contents).hexdigest()

    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")

    row = db.query(Document).filter(Document.file_sha256 == computed_hash).first()
    if not row:
        return success_response(
            data={
                "status": "NOT_FOUND",
                "reason": "No matching registered document found for this file hash. The document may be altered or unregistered.",
            },
            request_id=getattr(request.state, "request_id", None),
        )

    result = verify_document_and_log(
        db=db,
        public_document_id=row.public_document_id,
        requester_ip=client_ip,
        user_agent=user_agent,
    )
    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )

