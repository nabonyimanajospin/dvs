import logging
import re

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse  # noqa: F401
from pydantic import BaseModel, EmailStr
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.responses import UTCJSONResponse
from app.api.deps import get_current_student_email
from app.core.config import settings
from app.core.cookies import clear_student_session_cookies, set_student_session_cookies
from app.core.database import get_db
from app.core.responses import success_response
from app.core.security import create_access_token
from app.models.document import Document
from app.models.enums import DocumentStatus
from app.models.student import Student
from app.schemas.common import ApiResponse
from app.services.document_service import dispute_document_record
from app.services.otp_service import (
    generate_otp_code,
    store_otp_code,
    validate_otp_code,
)
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter

router = APIRouter()
logger = logging.getLogger(__name__)

# Per email address: strict, so nobody can be flooded with codes.
_otp_request_limiter = (
    RedisRateLimiter(max_requests=5, window_seconds=600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=5, window_seconds=600)
)

# Per network address: generous, because a campus or a computer lab is many students behind one address.
_otp_request_ip_limiter = (
    RedisRateLimiter(max_requests=60, window_seconds=600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=60, window_seconds=600)
)

_otp_verify_limiter = (
    RedisRateLimiter(max_requests=10, window_seconds=600)
    if settings.REDIS_URL
    else InMemoryRateLimiter(max_requests=10, window_seconds=600)
)


class StudentPortalLoginRequest(BaseModel):
    email: EmailStr


class StudentPortalVerifyRequest(BaseModel):
    email: EmailStr
    code: str


def _student_cookie_response(data: dict, student_token: str) -> JSONResponse:
    """Return a standard success-envelope JSONResponse with session cookies set.

    SECURITY (A01): Always wraps data in the standard ApiEnvelope so the
    frontend apiFetch helper receives {"success": true, "data": {...}} and
    does not mistakenly throw "Verification failed" despite valid cookies.
    """
    content = success_response(data=data)
    resp = UTCJSONResponse(content=content)
    set_student_session_cookies(resp, student_token)
    return resp


@router.post("/otp/request", response_model=ApiResponse[dict])
def request_student_login_otp(
    payload: StudentPortalLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    client_ip = request.client.host if request.client else "unknown"

    if not _otp_request_ip_limiter.allow_request(f"student_otp_ip:{client_ip}"):
        raise HTTPException(status_code=429, detail="Too many OTP requests from this IP. Try again later.")

    if not _otp_request_limiter.allow_request(f"student_otp_req:{email}"):
        raise HTTPException(status_code=429, detail="Too many OTP requests for this email. Try again later.")

    # Check if email is registered in student table or document table
    student_exists = db.query(Student).filter(Student.email == email).first() is not None
    doc_exists = db.query(Document).filter(
        Document.holder_email == email,
        Document.deleted_at.is_(None),
    ).first() is not None

    if student_exists or doc_exists:
        otp_code = generate_otp_code()
        store_otp_code(f"student_portal:{email}", otp_code)
        from app.services.outbox_service import queue_transactional_email
        otp_body = (
            f"<p>Dear Student / Graduate,</p>"
            f"<p>Your one-time login code for the Digital Document Verification System (DDVS) Student Portal is:</p>"
            f"<h2 style='letter-spacing: 4px; font-family: monospace;'>{otp_code}</h2>"
            f"<p>This code expires in 15 minutes. Do not share it with anyone.</p>"
        )
        queue_transactional_email(
            db,
            recipient=email,
            subject="Your DDVS Student Portal Access Code",
            body=otp_body,
            metadata={"type": "student_portal_otp", "email": email},
        )
        db.commit()

    # Q15: Always return a successful response to prevent email enumeration
    return success_response(
        data={
            "otp_requested": True,
            "message": "If this email is registered, you will receive an OTP shortly.",
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/otp/verify")
def verify_student_login_otp(
    payload: StudentPortalVerifyRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    code = payload.code.strip()

    if not _otp_verify_limiter.allow_request(f"student_otp_ver:{email}"):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Try again later.")

    if not validate_otp_code(f"student_portal:{email}", code):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification code.")

    # Return profiles
    students = db.query(Student).filter(Student.email == email).all()

    if not students:
        doc = db.query(Document).filter(
            Document.holder_email == email,
            Document.deleted_at.is_(None),
        ).first()
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No student profile found for this email. Contact your institution to link your profile.",
            )
        token = create_access_token(subject=f"holder:{email}", expires_minutes=30 * 24 * 60)
        return _student_cookie_response(
            data={
                "email": email,
                "role": "student",
                "profiles": [],
                "holder_only": True,
            },
            student_token=token,
        )

    token = create_access_token(subject=f"student:{email}", expires_minutes=30 * 24 * 60)
    profiles = [
        {
            "id": str(s.id),
            "student_number": s.student_number,
            "full_name": s.full_name,
            "institution_name": s.institution.name,
            "program": s.program,
        }
        for s in students
    ]

    return _student_cookie_response(
        data={
            "email": email,
            "role": "student",
            "profiles": profiles,
        },
        student_token=token,
    )


@router.get("/me")
def get_student_me(
    email: str = Depends(get_current_student_email),
    db: Session = Depends(get_db),
):
    students = db.query(Student).filter(Student.email == email).all()
    profiles = [
        {
            "id": str(s.id),
            "student_number": s.student_number,
            "full_name": s.full_name,
            "institution_name": s.institution.name,
            "program": s.program,
            "department": s.department,
            "level": s.level,
            "enrollment_year": s.enrollment_year,
            "graduation_year": s.graduation_year,
        }
        for s in students
    ]

    return success_response(
        data={
            "email": email,
            "role": "student",
            "profiles": profiles,
        }
    )


@router.get("/documents")
def get_student_documents(
    email: str = Depends(get_current_student_email),
    db: Session = Depends(get_db),
    limit: int = 50,
    offset: int = 0,
):
    # Q33: Enforce bounded pagination — never load an unbounded result set.
    if limit < 1:
        limit = 1
    if limit > 100:
        limit = 100
    if offset < 0:
        offset = 0

    # Query documents where holder_email == email or linked student email == email
    # Exclude pending_approval documents
    base_query = (
        db.query(Document)
        .outerjoin(Student, Document.student_id == Student.id)
        .filter(
            or_(
                Document.holder_email == email,
                Student.email == email,
            ),
            Document.status != DocumentStatus.pending_approval,
            Document.deleted_at.is_(None),
        )
        .order_by(Document.created_at.desc())
    )

    total = base_query.count()
    docs = base_query.offset(offset).limit(limit).all()

    return success_response(
        data={
            "documents": [
                {
                    "public_document_id": d.public_document_id,
                    "holder_name": d.holder_name,
                    "document_type": d.document_type,
                    "department": d.department,
                    "issue_year": d.issue_year,
                    "grade_class": d.grade_class,
                    "status": d.status.value,
                    "institution_name": d.institution.name,
                    "evidence_type": d.evidence_type,
                    "expires_at": d.expires_at.isoformat() if d.expires_at else None,
                    "has_pdf": bool(d.stamped_pdf_key),
                }
                for d in docs
            ],
            "pagination": {
                "total": total,
                "limit": limit,
                "offset": offset,
                "has_more": (offset + limit) < total,
            },
        }
    )


@router.get("/documents/{public_document_id:path}/pdf")
def get_student_pdf(
    public_document_id: str,
    email: str = Depends(get_current_student_email),
    db: Session = Depends(get_db),
):
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")

    doc = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    # Authorize: check if student email matches
    is_owner = doc.holder_email == email or (doc.student and doc.student.email == email)
    if not is_owner:
        raise HTTPException(status_code=403, detail="Access denied. You do not own this document.")

    if not doc.stamped_pdf_key or doc.status == DocumentStatus.pending_approval:
        raise HTTPException(status_code=404, detail="PDF not available")

    from app.services.artifact_access import check_pdf_access
    pdf_bytes = check_pdf_access(db, public_document_id, holder_email=email)

    from fastapi.responses import Response as _Response
    return _Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{public_document_id}_official.pdf"'},
    )


@router.post("/documents/{public_document_id:path}/dispute")
def dispute_student_document(
    public_document_id: str,
    email: str = Depends(get_current_student_email),
    db: Session = Depends(get_db),
):
    if not re.match(r"^[A-Za-z0-9\-_/]+$", public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")

    doc = db.query(Document).filter(
        Document.public_document_id == public_document_id,
        Document.deleted_at.is_(None),
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    # Authorize
    is_owner = doc.holder_email == email or (doc.student and doc.student.email == email)
    if not is_owner:
        raise HTTPException(status_code=403, detail="Access denied. You do not own this document.")

    if doc.status != DocumentStatus.revoked:
        raise HTTPException(status_code=400, detail="Only revoked documents can be disputed.")

    dispute_document_record(
        db=db,
        public_document_id=public_document_id,
        contact_email=email,
        actor_role="student",
    )

    return success_response(data={"status": "disputed"})


@router.get("/verifications")
def get_student_verification_history(
    email: str = Depends(get_current_student_email),
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
):
    """Retrieve verification check events for any credentials owned by this student/holder."""
    from sqlalchemy import select

    from app.models.logs import VerificationLog

    safe_limit = max(1, min(limit, 100))
    safe_offset = max(0, offset)

    student_doc_ids_subq = (
        select(Document.public_document_id)
        .outerjoin(Student, Document.student_id == Student.id)
        .where(
            or_(
                Document.holder_email == email,
                Student.email == email,
            )
        )
    )

    total = db.query(VerificationLog).filter(VerificationLog.public_document_id.in_(student_doc_ids_subq)).count()
    rows = (
        db.query(VerificationLog)
        .filter(VerificationLog.public_document_id.in_(student_doc_ids_subq))
        .order_by(VerificationLog.checked_at.desc())
        .offset(safe_offset)
        .limit(safe_limit)
        .all()
    )

    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [
                {
                    "id": v.id,
                    "document_id": v.public_document_id,
                    "outcome": v.outcome,
                    "requester_ip": v.requester_ip,
                    "checked_at": v.checked_at.isoformat() if v.checked_at else "",
                }
                for v in rows
            ],
        }
    )


@router.post("/logout")
def logout_student(
    request: Request,
    db: Session = Depends(get_db),
):
    from datetime import datetime, timezone

    from jose import JWTError

    from app.api.deps import extract_bearer_or_cookie
    from app.core.security import decode_session_token
    from app.models.refresh_session import RevokedToken
    
    token = extract_bearer_or_cookie(request, "student_access_token")
    if token:
        try:
            payload = decode_session_token(token, "access")
            jti = payload.get("jti")
            exp = payload.get("exp")
            if jti and exp:
                existing = db.query(RevokedToken).filter(RevokedToken.jti == jti).first()
                if not existing:
                    revoked = RevokedToken(
                        jti=jti,
                        expires_at=datetime.fromtimestamp(exp, tz=timezone.utc).replace(tzinfo=None)
                    )
                    db.add(revoked)
                    db.commit()
        except JWTError:
            pass

    content = success_response(data={"status": "success", "message": "Logged out successfully"})
    resp = UTCJSONResponse(content=content)
    clear_student_session_cookies(resp)
    return resp
