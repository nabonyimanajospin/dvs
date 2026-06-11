import hashlib
import threading
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.models.logs import VerificationLog
from app.services.email_service import send_admin_security_alert, send_document_verification_notice
from app.services.evidence_metadata import (
    compute_clearance_status,
    compute_membership_status,
    metadata_canonical_hash,
)
from app.services.file_integrity import sha256_bytes
from app.services.signing import verify_signature, verify_signature_for_institution
from app.services.storage import storage

# Outcome constants — use these everywhere instead of raw strings
OUTCOME_VERIFIED = "VERIFIED"
OUTCOME_NOT_FOUND = "NOT_FOUND"
OUTCOME_REVOKED = "REVOKED"
OUTCOME_DISPUTED = "DISPUTED"
OUTCOME_EXPIRED = "EXPIRED"
OUTCOME_TAMPERED = "TAMPERED"
FILE_HASH_CHECK_TTL = timedelta(hours=24)


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _as_aware_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _stored_file_hash_is_valid(row: Document, checked_at: datetime) -> bool:
    if not row.file_sha256 or not row.file_object_key:
        return True

    last_failed_at = _as_aware_utc(row.file_hash_check_failed_at)
    last_checked_at = _as_aware_utc(row.file_hash_checked_at)
    if last_failed_at:
        return False
    if last_checked_at and checked_at - last_checked_at < FILE_HASH_CHECK_TTL:
        return True

    try:
        actual_bytes = storage().read(row.file_object_key)
        actual_hash = sha256_bytes(actual_bytes)
        if actual_hash != row.file_sha256:
            row.file_hash_check_failed_at = checked_at.replace(tzinfo=None)
            return False
        row.file_hash_checked_at = checked_at.replace(tzinfo=None)
        row.file_hash_check_failed_at = None
        return True
    except Exception:
        row.file_hash_check_failed_at = checked_at.replace(tzinfo=None)
        return False


def _student_data(row: Document) -> dict:
    """Return student and academic record data if the document is linked to a student."""
    if not row.student:
        return {
            "student_id": None,
            "student_number": None,
            "student_program": None,
            "student_department": None,
            "student_level": None,
            "enrollment_year": None,
            "graduation_year": None,
            "academic_records": [],
        }
    s = row.student
    return {
        "student_id": str(s.id),
        "student_number": s.student_number,
        "student_program": s.program,
        "student_department": s.department,
        "student_level": s.level,
        "enrollment_year": s.enrollment_year,
        "graduation_year": s.graduation_year,
        "academic_records": [
            {
                "course_code": r.course_code,
                "course_name": r.course_name,
                "credits": r.credits,
                "grade": r.grade,
                "score": r.score,
                "semester": r.semester,
                "academic_year": r.academic_year,
            }
            for r in sorted(
                s.academic_records,
                key=lambda r: (r.academic_year or "", r.course_name),
            )
        ],
    }


def _institution_branding(row: Document) -> dict:
    """Return institution branding fields for the verification response."""
    inst = row.institution
    return {
        "institution_name": inst.name,
        "institution_code": inst.code,
        "institution_logo_url": inst.logo_url,
        "institution_website": inst.website,
        "institution_email": inst.official_email,
        "holder_label": inst.holder_label,
    }


def _base_doc_data(row: Document, lock_details: bool = False) -> dict:
    """Common document fields returned in all verification outcomes."""
    meta = row.document_metadata or {}
    evidence_type = row.evidence_type or "full_transcript"

    # Compute auto-calculated statuses
    membership_status = None
    clearance_status = None
    if evidence_type == "membership" and not lock_details:
        membership_status = compute_membership_status(meta)
    if evidence_type == "clearance" and not lock_details:
        clearance_status = compute_clearance_status(meta)

    # Confidence indicators
    has_pdf = bool(row.stamped_pdf_key and row.institution.allow_public_pdf)
    has_academic_records = bool(row.student and row.student.academic_records)

    if lock_details:
        student_data = {
            "student_id": None,
            "student_number": None,
            "student_program": None,
            "student_department": None,
            "student_level": None,
            "enrollment_year": None,
            "graduation_year": None,
            "academic_records": [],
        }
        stamped_pdf_url = None
        evidence_meta = {}
    else:
        student_data = _student_data(row)
        stamped_pdf_url = (
            f"/api/v1/verification/{row.public_document_id}/pdf"
            if row.stamped_pdf_key and row.institution.allow_public_pdf
            else None
        )
        evidence_meta = meta

    return {
        "public_document_id": row.public_document_id,
        "holder_name": row.holder_name,
        "document_type": row.document_type,
        "department": row.department if not lock_details else None,
        "issue_year": row.issue_year,
        "grade_class": row.grade_class if not lock_details else None,
        "evidence_type": evidence_type,
        "document_metadata": evidence_meta,
        "membership_status": membership_status,
        "clearance_status": clearance_status,
        # Branding
        **_institution_branding(row),
        # PDF — only expose URL if institution allows it
        "stamped_pdf_url": stamped_pdf_url,
        "file_sha256": row.file_sha256 if not lock_details else None,
        "created_at": row.created_at.isoformat(),
        "last_modified_at": row.last_modified_at.isoformat() if row.last_modified_at else None,
        # Confidence indicator booleans
        "has_pdf": has_pdf,
        "has_academic_records": has_academic_records,
        "details_locked": lock_details,
        **student_data,
    }


def verify_document_and_log(
    db: Session,
    public_document_id: str,
    requester_ip: str,
    user_agent: str | None,
    pin: str | None = None,
) -> dict:
    checked_at = _now_utc()
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()

    if not row:
        db.add(VerificationLog(
            public_document_id=public_document_id,
            outcome=OUTCOME_NOT_FOUND,
            requester_ip=requester_ip,
            user_agent=user_agent,
        ))
        db.commit()
        return {
            "status": OUTCOME_NOT_FOUND,
            "reason": (
                "This Document ID does not exist in the system. "
                "Possible reasons: the document was never registered on this platform, "
                "the issuing institution is not registered, or the document may be forged."
            ),
            "public_document_id": public_document_id,
        }

    # Draft / pending approval status check
    if row.status == DocumentStatus.pending_approval:
        db.add(VerificationLog(
            public_document_id=public_document_id,
            outcome=OUTCOME_NOT_FOUND,
            requester_ip=requester_ip,
            user_agent=user_agent,
        ))
        db.commit()
        return {
            "status": OUTCOME_NOT_FOUND,
            "reason": (
                "This document is a draft pending institutional approval and is not yet active."
            ),
            "public_document_id": public_document_id,
        }

    # Check Verification PIN matching if set on active document
    lock_details = False
    if row.verification_pin_hash:
        if not pin:
            lock_details = True
        else:
            hashed_input = hashlib.sha256(pin.strip().encode()).hexdigest()
            if hashed_input != row.verification_pin_hash:
                lock_details = True

    if row.expires_at and checked_at > row.expires_at.replace(tzinfo=timezone.utc):
        outcome = OUTCOME_EXPIRED
        result = {
            "status": OUTCOME_EXPIRED,
            "reason": "This document was genuine but its validity period has ended. Detailed records are locked." if lock_details else "This document was genuine but its validity period has ended.",
            **_base_doc_data(row, lock_details),
            "expires_at": row.expires_at.isoformat(),
        }
    elif row.status == DocumentStatus.active:
        sig_valid = True
        file_hash_valid = _stored_file_hash_is_valid(row, checked_at)

        if not file_hash_valid:
            outcome = OUTCOME_TAMPERED
            result = {
                "status": OUTCOME_TAMPERED,
                "reason": "The PDF file for this document does not match its registered hash. The file may have been replaced. Do not trust this document.",
                "public_document_id": row.public_document_id,
            }
        elif row.signature:
            meta_hash = metadata_canonical_hash(row.document_metadata or {})
            sig_valid = verify_signature_for_institution(
                institution=row.institution,
                public_document_id=row.public_document_id,
                holder_name=row.holder_name,
                document_type=row.document_type,
                department=row.department,
                issue_year=row.issue_year,
                signature_b64=row.signature,
                file_sha256=row.file_sha256,
                metadata_hash=meta_hash,
            ) or verify_signature(
                public_document_id=row.public_document_id,
                holder_name=row.holder_name,
                document_type=row.document_type,
                department=row.department,
                issue_year=row.issue_year,
                institution_code=row.institution.code,
                signature_b64=row.signature,
            )
            if not sig_valid:
                outcome = OUTCOME_TAMPERED
                result = {
                    "status": OUTCOME_TAMPERED,
                    "reason": "This document record has been tampered with. The digital signature does not match. Do not trust this document.",
                    "public_document_id": row.public_document_id,
                }
            else:
                outcome = OUTCOME_VERIFIED
                result = {
                    "status": OUTCOME_VERIFIED,
                    "reason": "Detailed records are locked. Enter the 6-digit Verification PIN to view academic records." if lock_details else None,
                    **_base_doc_data(row, lock_details),
                    "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                    "signature_verified": True,
                }
        else:
            outcome = OUTCOME_VERIFIED
            result = {
                "status": OUTCOME_VERIFIED,
                "reason": "Detailed records are locked. Enter the 6-digit Verification PIN to view academic records." if lock_details else None,
                **_base_doc_data(row, lock_details),
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "signature_verified": False,
            }
    elif row.status == DocumentStatus.revoked:
        outcome = OUTCOME_REVOKED
        result = {
            "status": OUTCOME_REVOKED,
            "reason": "This document was revoked by the issuing institution. Detailed records are locked." if lock_details else (row.revoke_reason or "This document has been revoked by the issuing institution."),
            **_base_doc_data(row, lock_details),
            "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        }
    elif row.status == DocumentStatus.disputed:
        outcome = OUTCOME_DISPUTED
        result = {
            "status": OUTCOME_DISPUTED,
            "reason": (
                "This document has been revoked by the issuing institution, "
                "but the document holder has contested this decision. "
                "Please contact the institution directly for clarification."
            ),
            **_base_doc_data(row, lock_details),
        }
    else:
        outcome = OUTCOME_EXPIRED
        result = {
            "status": OUTCOME_EXPIRED,
            "reason": "This document is no longer valid.",
            **_base_doc_data(row, lock_details),
        }

    if outcome == OUTCOME_TAMPERED:
        threading.Thread(
            target=send_admin_security_alert,
            kwargs={
                "subject": f"DVS Security Alert: Tampered document detected - {public_document_id}",
                "body": (
                    "<p>A document with a broken digital signature was detected during public verification.</p>"
                    f"<ul><li><strong>Document ID:</strong> {public_document_id}</li>"
                    f"<li><strong>Institution:</strong> {row.institution.name}</li>"
                    f"<li><strong>Requester IP:</strong> {requester_ip}</li>"
                    f"<li><strong>Time:</strong> {checked_at.isoformat()}</li></ul>"
                    "<p>Please investigate immediately.</p>"
                ),
            },
            daemon=True,
        ).start()

    db.add(VerificationLog(
        public_document_id=public_document_id,
        outcome=outcome,
        requester_ip=requester_ip,
        user_agent=user_agent,
        checked_at=checked_at,
    ))
    db.commit()

    threading.Thread(
        target=send_document_verification_notice,
        kwargs={
            "institution_name": row.institution.name,
            "to_email": row.institution.official_email,
            "public_document_id": row.public_document_id,
            "verifier_ip": requester_ip,
            "checked_at": checked_at.isoformat(),
            "outcome": outcome,
        },
        daemon=True,
    ).start()

    return result
