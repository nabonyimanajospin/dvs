import secrets
from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response, File, UploadFile
from fastapi.responses import Response as _FastAPIResponse
from urllib.parse import quote
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.schemas.common import ApiResponse
from app.schemas.document import VerificationResponse
from app.services.artifact_access import check_pdf_access
from app.services.email_service import send_document_otp_code
from app.services.otp_service import (
    generate_otp_code,
    issue_proof_access_token,
    store_otp_code,
    validate_otp_code,
    validate_proof_access_token,
)
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.services.storage import storage
from app.services.verification_service import document_requires_proof_unlock, verify_document_and_log

# T06 — Proof-unlock token cookie name.  HttpOnly keeps it out of JS and URLs.
_PROOF_TOKEN_COOKIE = "dvs_proof_token"
# Proof tokens share the same TTL as OTP codes.
_PROOF_TOKEN_COOKIE_TTL = getattr(settings, "OTP_CODE_TTL_SECONDS", 300)

router = APIRouter()
_qr_cache: dict[str, bytes] = {}
_QR_CACHE_MAX_ENTRIES = 500  # ~small PNGs; hard cap keeps process RAM bounded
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

_verify_file_limiter = (
    RedisRateLimiter(max_requests=10, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=10, window_seconds=60)
)

# SECURITY: Rate limit public endpoints to prevent scraping and DoS
_public_stats_limiter = (
    RedisRateLimiter(max_requests=30, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=30, window_seconds=60)
)

_public_institutions_limiter = (
    RedisRateLimiter(max_requests=30, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=30, window_seconds=60)
)

# Simple process-local fallback when Redis is unavailable (public stats only)
import time as _time
_stats_mem: dict = {}
_STATS_MEM_TTL = 60


def _json_with_cache(payload: dict, cache_control: str) -> Response:
    from fastapi.responses import JSONResponse
    return JSONResponse(content=payload, headers={"Cache-Control": cache_control})


@router.get("/public/stats")
def public_stats(request: Request, db: Session = Depends(get_db)):
    """Public aggregate counts shown on the landing page. No auth required."""
    # SECURITY: Rate limit to prevent scraping
    client_ip = request.client.host if request.client else "unknown"
    if not _public_stats_limiter.allow_request(f"stats:{client_ip}"):
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    
    from app.models.institution import Institution
    from app.models.enums import InstitutionStatus, DocumentStatus
    from app.models.logs import VerificationLog
    from app.services.stats_cache import get_public_stats, set_public_stats

    cached = get_public_stats()
    if cached is None:
        now = _time.monotonic()
        if _stats_mem.get("expires_at", 0) > now:
            cached = _stats_mem.get("data")
    if cached is not None:
        return _json_with_cache(
            success_response(data=cached),
            "public, max-age=30, s-maxage=60, stale-while-revalidate=60",
        )

    institutions = db.query(Institution).filter(
        Institution.status == InstitutionStatus.approved
    ).count()
    documents = db.query(Document).filter(
        Document.status == DocumentStatus.active
    ).count()
    verifications = db.query(VerificationLog).count()

    data = {"institutions": institutions, "documents": documents, "verifications": verifications}
    set_public_stats(data)
    _stats_mem["data"] = data
    _stats_mem["expires_at"] = _time.monotonic() + _STATS_MEM_TTL
    return _json_with_cache(
        success_response(data=data),
        "public, max-age=30, s-maxage=60, stale-while-revalidate=60",
    )


@router.get("/public/institutions")
def public_institutions(request: Request, db: Session = Depends(get_db)):
    """Public list of approved institutions shown on the landing page and /institutions directory."""
    # SECURITY: Rate limit to prevent scraping
    client_ip = request.client.host if request.client else "unknown"
    if not _public_institutions_limiter.allow_request(f"institutions:{client_ip}"):
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    
    from sqlalchemy import or_
    from app.models.institution import Institution
    from app.models.enums import InstitutionStatus
    from app.services.stats_cache import get_public_institutions, set_public_institutions

    # Only return cached list if it has items (do not lock in an empty list)
    cached = get_public_institutions()
    if cached and len(cached) > 0:
        return _json_with_cache(
            success_response(data=cached),
            "no-cache, no-store, must-revalidate",
        )

    rows = (
        db.query(Institution)
        .filter(Institution.status == InstitutionStatus.approved)
        .order_by(Institution.name.asc())
        .all()
    )
    data = [
        {
            "name": r.name,
            "code": r.code,
            "website": r.website,
            "logo_url": r.logo_url,
            "holder_label": r.holder_label or "Student",
        }
        for r in rows
    ]
    if data:
        set_public_institutions(data)

    return _json_with_cache(
        success_response(data=data),
        "no-cache, no-store, must-revalidate",
    )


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

    # In-memory cache check
    if public_document_id in _qr_cache:
        return Response(
            content=_qr_cache[public_document_id],
            media_type="image/png",
            headers={"Cache-Control": "public, max-age=300, s-maxage=600"},
        )

    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if row.status != DocumentStatus.active:
        raise HTTPException(status_code=404, detail="Document not found")

    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_document_id, safe='')}"
    qr_data = generate_qr_bytes(verify_url)

    # Cache management
    if len(_qr_cache) >= _QR_CACHE_MAX_ENTRIES:
        # Simple FIFO eviction
        first_key = next(iter(_qr_cache))
        del _qr_cache[first_key]
    _qr_cache[public_document_id] = qr_data
    return Response(
        content=qr_data,
        media_type="image/png",
        headers={"Cache-Control": "public, max-age=300, s-maxage=600"},
    )


@router.get("/{public_document_id:path}/pdf")
def public_pdf(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    """Serve the stamped PDF via the single authoritative artifact-access policy.

    T05: all access checks are delegated to artifact_access.check_pdf_access.
    T06: proof-access token is read from a secure HttpOnly cookie — never from
         a query parameter — so it cannot leak via browser history or referrer logs.
    """
    import re
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")

    # T06: read proof token from HttpOnly cookie, not query string.
    proof_token = request.cookies.get(_PROOF_TOKEN_COOKIE)

    pdf_bytes = check_pdf_access(
        db,
        public_document_id,
        proof_access_token=proof_token,
    )

    return _FastAPIResponse(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{public_document_id}_official.pdf"',
            # T06: suppress referrer so the proof token cannot leak to the PDF itself
            # or any embedded resource.
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "private, no-store",
        },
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


@router.post("/{public_document_id:path}/pin", response_model=ApiResponse[VerificationResponse])
def verify_document_with_pin(
    public_document_id: str,
    request: Request,
    response: Response,
    pin: str = Body(..., min_length=6, max_length=6, embed=True),
    db: Session = Depends(get_db),
):
    """Unlock proof details with PIN.

    T06: PIN is accepted only in the request body (never in a query string).
    On successful unlock the proof-access token is set as an HttpOnly cookie
    so the /pdf route never needs to accept it in the URL.
    """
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

    # T06: deliver proof-access token as a short-lived HttpOnly cookie.
    # The token is still returned in the JSON body for backward compat with
    # existing frontend code, but the cookie is the canonical path for /pdf.
    proof_token = result.get("proof_access_token")
    if proof_token:
        response.set_cookie(
            key=_PROOF_TOKEN_COOKIE,
            value=proof_token,
            max_age=_PROOF_TOKEN_COOKIE_TTL,
            httponly=True,
            secure=settings.ENV.lower() == "production",
            samesite="strict",
            path=f"/api/v1/verification/{quote(public_document_id, safe='')}/pdf",
        )

    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id:path}/otp/verify")
def verify_document_otp(
    public_document_id: str,
    request: Request,
    response: Response,
    code: str = Body(..., min_length=6, max_length=6, embed=True),
    challenge_id: str | None = Body(default=None, embed=True),
    db: Session = Depends(get_db),
):
    """Verify a one-time OTP code and unlock proof access.

    T06: on success the proof-access token is set as an HttpOnly cookie scoped
    to the /pdf path so it never appears in browser URLs or server logs.
    """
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

    # Use challenge_id-scoped key if provided, fall back to legacy key for backward compat.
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

    # T06: deliver proof-access token as a short-lived HttpOnly cookie.
    proof_token = result.get("proof_access_token")
    if proof_token:
        response.set_cookie(
            key=_PROOF_TOKEN_COOKIE,
            value=proof_token,
            max_age=_PROOF_TOKEN_COOKIE_TTL,
            httponly=True,
            secure=settings.ENV.lower() == "production",
            samesite="strict",
            path=f"/api/v1/verification/{quote(public_document_id, safe='')}/pdf",
        )

    return success_response(data=result, request_id=getattr(request.state, "request_id", None))


@router.get("/{public_document_id:path}", response_model=ApiResponse[VerificationResponse])
def verify_document(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")

    if not _rate_limiter.allow_request(client_ip):
        return _json_with_cache(
            success_response(
                data={
                    "status": "RATE_LIMITED",
                    "reason": "Too many requests. Try again in one minute.",
                    "public_document_id": public_document_id,
                },
                request_id=getattr(request.state, "request_id", None),
            ),
            "no-store",
        )

    result = verify_document_and_log(
        db=db,
        public_document_id=public_document_id,
        requester_ip=client_ip,
        user_agent=user_agent,
        pin=None,
    )
    payload = success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
    # Unlocked proofs / sensitive outcomes: never shared at the edge.
    if result.get("status") in {"TAMPERED", "RATE_LIMITED", "ISSUER_SUSPENDED", "STORAGE_UNAVAILABLE"}:
        cache_control = "no-store"
    elif result.get("details_locked") or result.get("proof_access_token"):
        cache_control = "private, max-age=15"
    else:
        cache_control = "public, max-age=15, s-maxage=30, stale-while-revalidate=30"
    return _json_with_cache(payload, cache_control)


@router.post("/verify-file")
def verify_file(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    import hashlib
    import io

    from app.models.logs import VerificationLog
    from app.services.document_id import extract_document_ids_from_text

    client_ip = request.client.host if request.client else "unknown"
    if not _verify_file_limiter.allow_request(client_ip):
        raise HTTPException(status_code=429, detail="Too many file verification requests. Try again later.")

    contents = file.file.read(25 * 1024 * 1024 + 1)
    if len(contents) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is too large. Maximum allowed size is 25 MB.")
    from app.services.upload_validation import validate_pdf_content
    validate_pdf_content(contents)

    computed_hash = hashlib.sha256(contents).hexdigest()
    user_agent = request.headers.get("user-agent")

    def _log_tampered(public_document_id: str, reason: str):
        db.add(VerificationLog(
            public_document_id=public_document_id,
            outcome="TAMPERED",
            requester_ip=client_ip,
            user_agent=user_agent,
        ))
        db.commit()
        return success_response(
            data={
                "status": "TAMPERED",
                "reason": reason,
                "public_document_id": public_document_id,
            },
            request_id=getattr(request.state, "request_id", None),
        )

    # Only the official stamped PDF hash may produce a VERIFIED outcome.
    stamped_row = db.query(Document).filter(Document.stamped_file_sha256 == computed_hash).first()
    if stamped_row:
        result = verify_document_and_log(
            db=db,
            public_document_id=stamped_row.public_document_id,
            requester_ip=client_ip,
            user_agent=user_agent,
        )
        return success_response(
            data=result,
            request_id=getattr(request.state, "request_id", None),
        )

    # Pre-stamp / unofficial copy: same bytes as registration upload but not the stamped credential.
    original_row = db.query(Document).filter(Document.file_sha256 == computed_hash).first()
    if original_row:
        return _log_tampered(
            original_row.public_document_id,
            (
                "This PDF matches an internal registration copy but not the official stamped "
                "credential issued by DDVS. Use the stamped PDF with the embedded QR code, "
                "or verify by Document ID."
            ),
        )

    extracted_doc_id = None
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(contents))
        full_text = " ".join(page.extract_text() or "" for page in reader.pages)
        for candidate in extract_document_ids_from_text(full_text):
            if db.query(Document.id).filter(Document.public_document_id == candidate).first():
                extracted_doc_id = candidate
                break
    except Exception:
        extracted_doc_id = None

    if extracted_doc_id:
        return _log_tampered(
            extracted_doc_id,
            (
                f"WARNING: TAMPERED RECORD. The uploaded file references document ID "
                f"'{extracted_doc_id}', but its contents do not match the official stamped "
                "PDF registered on DDVS."
            ),
        )

    return success_response(
        data={
            "status": "NOT_FOUND",
            "reason": (
                "No matching registered document found for this file. "
                "This PDF is not the official stamped credential on DDVS, or it was never registered."
            ),
        },
        request_id=getattr(request.state, "request_id", None),
    )
