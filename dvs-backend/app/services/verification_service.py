import threading
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.models.logs import VerificationLog
from app.services.email_service import send_admin_security_alert, send_document_verification_notice
from app.services.signing import verify_signature, verify_signature_for_institution


def _base_doc_data(row: Document) -> dict:
    """Common document fields returned in all verification outcomes."""
    return {
        "public_document_id": row.public_document_id,
        "holder_name": row.holder_name,
        "document_type": row.document_type,
        "department": row.department,
        "issue_year": row.issue_year,
        "grade_class": row.grade_class,
        "institution_name": row.institution.name,
        "institution_code": row.institution.code,
        "stamped_pdf_url": f"/assets/stamped/{row.stamped_pdf_key}" if row.stamped_pdf_key else None,
        "created_at": row.created_at.isoformat(),
        "last_modified_at": row.last_modified_at.isoformat() if row.last_modified_at else None,
    }


def verify_document_and_log(
    db: Session,
    public_document_id: str,
    requester_ip: str,
    user_agent: str | None,
) -> dict:
    row = db.query(Document).filter(Document.public_document_id == public_document_id).first()

    if not row:
        db.add(VerificationLog(
            public_document_id=public_document_id,
            outcome="NOT_FOUND",
            requester_ip=requester_ip,
            user_agent=user_agent,
        ))
        db.commit()
        return {
            "status": "NOT_FOUND",
            "reason": (
                "This Document ID does not exist in the system. "
                "Possible reasons: the document was never registered on this platform, "
                "the issuing institution is not registered, or the document may be forged."
            ),
            "public_document_id": public_document_id,
        }

    if row.expires_at and datetime.now(timezone.utc) > row.expires_at.replace(tzinfo=timezone.utc):
        outcome = "EXPIRED"
        result = {
            "status": "EXPIRED",
            "reason": "This document was genuine but its validity period has ended.",
            **_base_doc_data(row),
            "expires_at": row.expires_at.isoformat(),
        }
    elif row.status == DocumentStatus.active:
        sig_valid = True
        if row.signature:
            sig_valid = verify_signature_for_institution(
                institution=row.institution,
                public_document_id=row.public_document_id,
                holder_name=row.holder_name,
                document_type=row.document_type,
                department=row.department,
                issue_year=row.issue_year,
                signature_b64=row.signature,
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
            outcome = "TAMPERED"
            result = {
                "status": "TAMPERED",
                "reason": "This document record has been tampered with. The digital signature does not match. Do not trust this document.",
                "public_document_id": row.public_document_id,
            }
        else:
            outcome = "VERIFIED"
            result = {
                "status": "VERIFIED",
                "reason": None,
                **_base_doc_data(row),
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "signature_verified": True,
            }
    elif row.status == DocumentStatus.revoked:
        outcome = "REVOKED"
        result = {
            "status": "REVOKED",
            "reason": row.revoke_reason or "This document has been revoked by the issuing institution.",
            **_base_doc_data(row),
            "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        }
    elif row.status == DocumentStatus.disputed:
        outcome = "DISPUTED"
        result = {
            "status": "DISPUTED",
            "reason": (
                "This document has been revoked by the issuing institution, "
                "but the document holder has contested this decision. "
                "Please contact the institution directly for clarification."
            ),
            **_base_doc_data(row),
        }
    else:
        outcome = "EXPIRED"
        result = {
            "status": "EXPIRED",
            "reason": "This document is no longer valid.",
            **_base_doc_data(row),
        }

    checked_at = datetime.now(timezone.utc)

    if outcome == "TAMPERED":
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
