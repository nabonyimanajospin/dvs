import secrets
from urllib.parse import quote

from fastapi import (
    APIRouter,
    Body,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.responses import Response as _FastAPIResponse
from sqlalchemy.orm import Session

from app.core.responses import UTCJSONResponse
from app.core.config import settings
from app.core.cookies import PROOF_ACCESS_COOKIE, set_proof_access_cookies
from app.core.database import get_db
from pydantic import BaseModel, Field

from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.schemas.common import ApiResponse
from app.schemas.document import VerificationResponse
from app.services.artifact_access import check_pdf_access
from app.services.email_service import send_document_otp_code
from app.services.otp_service import (
    generate_otp_code,
    store_otp_code,
    validate_otp_code,
)
from app.services import api_keys
from app.services.holder_access import unlock_email
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter
from app.services.verification_service import resolve_typed_document_id, verify_document_and_log

router = APIRouter()
_qr_cache: dict[str, bytes] = {}
_QR_CACHE_MAX_ENTRIES = 500  # ~small PNGs; hard cap keeps process RAM bounded
_rate_limiter = (
    RedisRateLimiter(max_requests=45, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=45, window_seconds=60)
)

_api_key_limiter = (
    RedisRateLimiter(max_requests=api_keys.PER_KEY_REQUESTS_PER_MINUTE, window_seconds=60)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=api_keys.PER_KEY_REQUESTS_PER_MINUTE, window_seconds=60)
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

# A PIN never changes by itself, so guesses are also counted per document whatever address they come from:
# at 50 an hour, trying half of the million possible PINs takes more than a year.
_pin_document_limiter = (
    RedisRateLimiter(max_requests=50, window_seconds=3600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=50, window_seconds=3600)
)

_confirm_holder_limiter = (
    RedisRateLimiter(max_requests=8, window_seconds=300)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=8, window_seconds=300)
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

def _json_with_cache(payload: dict, cache_control: str) -> Response:
    from fastapi.responses import JSONResponse  # noqa: F401
    return UTCJSONResponse(content=payload, headers={"Cache-Control": cache_control})


@router.get("/public/stats")
def public_stats(request: Request, db: Session = Depends(get_db)):
    """Public aggregate counts shown on the landing page. No auth required."""
    # SECURITY: Rate limit to prevent scraping
    client_ip = request.client.host if request.client else "unknown"
    if not _public_stats_limiter.allow_request(f"stats:{client_ip}"):
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    
    from app.models.enums import DocumentStatus
    from app.models.institution import Institution
    from app.models.logs import VerificationLog
    from app.services.stats_cache import get_public_stats, set_public_stats

    cached = get_public_stats()
    if cached is not None:
        return _json_with_cache(
            success_response(data=cached),
            "public, max-age=30, s-maxage=60, stale-while-revalidate=60",
        )

    institutions = db.query(Institution).filter(
        Institution.status == InstitutionStatus.approved
    ).count()
    documents = db.query(Document).filter(
        Document.status == DocumentStatus.active,
        Document.deleted_at.is_(None),
    ).count()
    verifications = db.query(VerificationLog).count()

    data = {"institutions": institutions, "documents": documents, "verifications": verifications}
    set_public_stats(data)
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
    
    from app.models.institution import Institution
    from app.services.stats_cache import (
        get_public_institutions,
        set_public_institutions,
    )

    # Only return cached list if it has items (do not lock in an empty list)
    cached = get_public_institutions()
    if cached and len(cached) > 0:
        return _json_with_cache(
            success_response(data=cached),
            "public, max-age=300, s-maxage=600, stale-while-revalidate=3600",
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
        "public, max-age=300, s-maxage=600, stale-while-revalidate=3600",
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

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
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
    proof_token = request.cookies.get(PROOF_ACCESS_COOKIE)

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

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    # A withdrawn, expired or disputed document can be opened too; one still waiting for approval does not exist yet.
    if not row or row.status == DocumentStatus.pending_approval:
        raise HTTPException(status_code=404, detail="Document not found or not available for OTP verification.")

    otp_email = unlock_email(row)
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

    from app.services.email_service import dispatch_email_async
    dispatch_email_async(send_document_otp_code, otp_email, public_document_id, otp_code)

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

    # Few tries per document, as for emailed codes: a six-digit PIN could otherwise be guessed with patience.
    if not _otp_verify_limiter.allow_request(f"pin:{client_ip}:{public_document_id}"):
        return success_response(
            data={
                "status": "RATE_LIMITED",
                "reason": "Too many PIN attempts for this document. Try again in five minutes.",
                "public_document_id": public_document_id,
            },
            request_id=getattr(request.state, "request_id", None),
        )

    if not _pin_document_limiter.allow_request(f"pin-document:{public_document_id}"):
        return success_response(
            data={
                "status": "RATE_LIMITED",
                "reason": "Too many PIN attempts for this document. Try again in an hour.",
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

    # Proof tokens are transported only in scoped HttpOnly cookies, never JSON.
    proof_token = result.pop("_proof_access_token", None)
    if proof_token:
        set_proof_access_cookies(response, public_document_id, proof_token)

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

    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")

    if not unlock_email(row):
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

    # Proof tokens are transported only in scoped HttpOnly cookies, never JSON.
    proof_token = result.pop("_proof_access_token", None)
    if proof_token:
        set_proof_access_cookies(response, public_document_id, proof_token)

    return success_response(data=result, request_id=getattr(request.state, "request_id", None))


class ConfirmHolderRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    grade: str | None = Field(default=None, max_length=80)


def _same_grade(printed: str, recorded: str) -> bool:
    """Capitals and spacing are ignored; anything else (B against B+, Credit against Distinction) is a difference."""
    return " ".join(printed.split()).casefold() == " ".join(recorded.split()).casefold()


@router.post("/{public_document_id:path}/confirm-holder")
def confirm_holder_name(
    public_document_id: str,
    body: ConfirmHolderRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Do the name (and, if given, the grade) printed on a paper match the official record? Yes or no, never the record.

    A fake paper can carry a genuine QR code or ID, and scanning it shows the real record. This lets the person
    holding the paper check that the name on it is the one on the record, without the record being revealed.
    Same words in another order, capitals and accents are ignored; a missing or different name is a no.
    An unknown or unfinished document also answers no, so it cannot be used to find out which IDs exist.

    The grade is answered only when the name matches, so the record's grade, which is otherwise behind a code or PIN,
    cannot be guessed by someone who does not even know whose document it is. ``grade_matches`` is null when it was not
    asked, not answered, or the record has no grade.
    """
    from app.services.certificate_match import compare_names

    client_ip = request.client.host if request.client else "unknown"
    if not _confirm_holder_limiter.allow_request(f"{client_ip}:{public_document_id.upper()}"):
        raise HTTPException(status_code=429, detail="Too many checks for this document. Please wait a few minutes.")
    row = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
        Document.status != DocumentStatus.pending_approval,
    ).first()
    matches = bool(row) and compare_names(body.name, row.holder_name)[0] == "same"
    data: dict = {"matches": matches}
    if body.grade is not None and body.grade.strip():
        recorded = (row.grade_class or "").strip() if matches else ""
        data["grade_matches"] = _same_grade(body.grade, recorded) if recorded else None
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.get("/{public_document_id:path}", response_model=ApiResponse[VerificationResponse])
def verify_document(
    public_document_id: str,
    request: Request,
    # No length limit on purpose: an unknown value is ignored, never a reason to refuse a public check.
    via: str | None = Query(default=None, description="How the verifier reached this check: id, qr or link."),
    db: Session = Depends(get_db),
):
    client_ip = request.client.host if request.client else "unknown"
    user_agent = request.headers.get("user-agent")

    # A trusted verifier (an employer's HR system) can present an access key: it has its own, higher limit, and its
    # checks are recorded under its name. A key that is wrong or revoked is refused, never quietly treated as anonymous.
    key = None
    presented_key = request.headers.get("x-api-key")
    if presented_key:
        key = api_keys.authenticate(db, presented_key)
        if key is None:
            raise HTTPException(status_code=401, detail="This access key is not valid, or it was revoked.")
    limiter, limiter_id = (_api_key_limiter, str(key.id)) if key else (_rate_limiter, client_ip)

    if not limiter.allow_request(limiter_id):
        return _json_with_cache(
            success_response(
                data={
                    "status": "RATE_LIMITED",
                    "reason": "Too many requests. Try again in one minute.",
                    "public_document_id": public_document_id[:80],
                },
                request_id=getattr(request.state, "request_id", None),
            ),
            "no-store",
        )

    if key is not None:
        user_agent = f"api-key:{key.name}"[:200]
        api_keys.record_use(db, key)
        db.commit()

    # The website says how the check was started; an access key is always "api". Anything else is not recorded.
    method = "api" if key is not None else (via if via in ("id", "qr", "link") else None)
    result = verify_document_and_log(
        db=db,
        public_document_id=resolve_typed_document_id(db, public_document_id),
        requester_ip=client_ip,
        user_agent=user_agent,
        pin=None,
        method=method,
    )
    payload = success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
    return _json_with_cache(payload, "no-store")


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

    def _log_tampered(public_document_id: str, reason: str, file_differs: bool = False):
        owner = db.query(Document.institution_id).filter(Document.public_document_id == public_document_id).scalar()
        db.add(VerificationLog(
            public_document_id=public_document_id,
            institution_id=owner,
            outcome="TAMPERED",
            requester_ip=client_ip,
            user_agent=user_agent,
            method="file",
        ))
        db.commit()
        data = {"status": "TAMPERED", "reason": reason, "public_document_id": public_document_id}
        if file_differs:
            # The document itself may be fine; only this copy cannot be confirmed. The page offers a check by ID.
            data["file_differs"] = True
        return success_response(data=data, request_id=getattr(request.state, "request_id", None))

    # Only the official stamped PDF hash may produce a VERIFIED outcome.
    stamped_row = db.query(Document).filter(
        Document.stamped_file_sha256 == computed_hash,
        Document.deleted_at.is_(None),
    ).first()
    if stamped_row:
        result = verify_document_and_log(
            db=db,
            public_document_id=stamped_row.public_document_id,
            requester_ip=client_ip,
            user_agent=user_agent,
            method="file",
        )
        return success_response(
            data=result,
            request_id=getattr(request.state, "request_id", None),
        )

    # Pre-stamp / unofficial copy: same bytes as registration upload but not the stamped credential.
    original_row = db.query(Document).filter(
        Document.file_sha256 == computed_hash,
        Document.deleted_at.is_(None),
    ).first()
    if original_row:
        return _log_tampered(
            original_row.public_document_id,
            (
                "This PDF matches an internal registration copy but not the official stamped "
                "credential issued by DDVS. Use the stamped PDF with the embedded QR code, "
                "or verify by Document ID."
            ),
        )

    # A print copy (several documents joined for printing) is not any holder's issued file, so it can never match.
    # Say what it is, and point to each document, instead of calling it altered. It is not counted as tampering.
    from app.services.bulk_download import print_pack_document_ids

    pack_ids = print_pack_document_ids(contents)
    if pack_ids is not None:
        owners = dict(
            db.query(Document.public_document_id, Document.institution_id)
            .filter(Document.public_document_id.in_(pack_ids), Document.deleted_at.is_(None))
            .all()
        )
        known = sorted(owners, key=pack_ids.index)
        for public_id in known[:50]:
            db.add(VerificationLog(
                public_document_id=public_id,
                institution_id=owners.get(public_id),
                outcome="PRINT_COPY",
                requester_ip=client_ip,
                user_agent=user_agent,
                method="file",
            ))
        db.commit()
        return success_response(
            data={
                "status": "PRINT_COPY",
                "reason": (
                    "This is a DDVS print copy: several documents joined into one file for printing on paper. It is "
                    "not the file any holder was given, so it cannot be confirmed by upload. Check each document by "
                    "its number, or upload that document's own issued PDF."
                ),
                "public_document_id": known[0] if known else None,
                "document_ids": known,
            },
            request_id=getattr(request.state, "request_id", None),
        )

    extracted_doc_id = None
    try:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(contents), strict=True)
        # Q27 / V04: Bound text extraction to first 5 pages to prevent resource exhaustion
        text_pieces = []
        for page in reader.pages[:5]:
            extracted = page.extract_text() or ""
            text_pieces.append(extracted[:10000])
            if sum(len(p) for p in text_pieces) > 50000:
                break
        full_text = " ".join(text_pieces)
        for candidate in extract_document_ids_from_text(full_text):
            if db.query(Document.id).filter(
                Document.public_document_id == candidate, Document.deleted_at.is_(None)
            ).first():
                extracted_doc_id = candidate
                break
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        extracted_doc_id = None

    if extracted_doc_id:
        # The file names a real document but is not byte-for-byte the issued file. That happens when it was edited,
        # and also when it was only re-saved or compressed (a messaging app does this). Both make this copy
        # unconfirmable, so the answer stays TAMPERED, but it says so plainly and points to a check by ID.
        return _log_tampered(
            extracted_doc_id,
            (
                f"This file does not match the exact file DDVS issued for document {extracted_doc_id}. Its content may have "
                "been edited, or the file may only have been re-saved or compressed (for example when sent through a "
                "messaging app), which also changes it. Do not rely on this copy. Check the document by its ID "
                "instead, or ask the holder for the original PDF."
            ),
            file_differs=True,
        )

    from app.services.upload_validation import pdf_is_blank

    if pdf_is_blank(contents):
        reason = (
            "This PDF is blank: no page shows any text, image or QR code, so it cannot be an official "
            "DDVS document."
        )
    else:
        reason = (
            "No matching registered document found for this file. It carries no DDVS stamp that matches "
            "the registry, so it is not the official stamped credential, or it was never registered. "
            "Only the exact stamped PDF issued by the institution can be verified this way."
        )
    return success_response(
        data={"status": "NOT_FOUND", "reason": reason},
        request_id=getattr(request.state, "request_id", None),
    )
