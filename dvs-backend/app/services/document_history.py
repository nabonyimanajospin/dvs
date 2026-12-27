"""The story of one document: what happened to it, by which role, and how often it was checked.

Built only from records that already exist (the audit trail and the verification log), so it
adds nothing new to keep. Staff see roles ("Registrar"), never other people's email addresses.
"""

from __future__ import annotations

import json
from datetime import datetime
from urllib.parse import quote

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document
from app.models.logs import AuditLog, VerificationLog
from app.services.holder_access import access_summary

EVENT_LABELS = {
    "document.create": "Registered",
    "document.approve": "Approved, stamped and signed",
    "admin.document.force_approve": "Approved by the platform administrator",
    "document.attach_source_pdf": "Certificate file attached",
    "document.add_holder_access": "An email or a PIN was added for the holder",
    "document.link_student": "Linked to a student record",
    "document.unlink_student": "Unlinked from a student record",
    "document.revoke": "Revoked",
    "admin.document.revoke": "Revoked by the platform administrator",
    "document.revoke_for_reissue": "Replaced by a corrected document",
    "document.reissue": "Issued as a correction of an earlier document",
    "document.dispute": "A dispute was raised",
    "document.dispute_resolved": "The dispute was resolved",
    "document.qr_regenerated": "QR image regenerated",
    "document.qr_downloaded": "QR image downloaded",
    "document.pdf_downloaded": "Stamped PDF downloaded",
}

ROLE_NAMES = {
    "institution_admin": "Institution administrator",
    "registrar": "Registrar",
    "auditor": "Auditor",
    "super_admin": "Platform administrator",
}

# Only these fields of an audit entry may be shown, so personal details never leak through.
_SHOWN_NOTES = ("reason", "resolution_note")


def _label(action: str) -> str:
    return EVENT_LABELS.get(action) or action.replace("admin.", "").replace("document.", "").replace("_", " ").capitalize()


def _note(metadata_json: str | None) -> str | None:
    if not metadata_json:
        return None
    try:
        data = json.loads(metadata_json)
    except (ValueError, TypeError):
        return None
    if not isinstance(data, dict):
        return None
    for key in _SHOWN_NOTES:
        value = data.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()[:500]
    return None


def build_document_history(db: Session, document: Document) -> dict:
    entries = (
        db.query(AuditLog)
        .filter(AuditLog.target_id == document.public_document_id)
        .filter(AuditLog.action.like("document.%") | AuditLog.action.like("admin.document.%"))
        .order_by(AuditLog.created_at.asc(), AuditLog.id.asc())
        .all()
    )
    timeline = [
        {
            "at": entry.created_at.isoformat(),
            "label": _label(entry.action),
            "by": ROLE_NAMES.get(entry.actor_role or "", "System"),
            "note": _note(entry.metadata_json),
        }
        for entry in entries
    ]
    if not any(event["label"] == EVENT_LABELS["document.create"] for event in timeline):
        timeline.insert(0, {"at": document.created_at.isoformat(), "label": "Registered", "by": "System", "note": None})

    outcomes = dict(
        db.query(VerificationLog.outcome, func.count(VerificationLog.id))
        .filter(VerificationLog.public_document_id == document.public_document_id)
        .group_by(VerificationLog.outcome)
        .all()
    )
    last_checked: datetime | None = (
        db.query(func.max(VerificationLog.checked_at))
        .filter(VerificationLog.public_document_id == document.public_document_id)
        .scalar()
    )

    student = document.student
    return {
        "document": {
            "public_document_id": document.public_document_id,
            "holder_name": document.holder_name,
            "document_type": document.document_type,
            "department": document.department,
            "issue_year": document.issue_year,
            "grade_class": document.grade_class,
            "status": document.status.value,
            "created_at": document.created_at.isoformat(),
            "expires_at": document.expires_at.isoformat() if document.expires_at else None,
            "revoke_reason": document.revoke_reason,
            "is_signed": bool(document.signature),
            "has_stamped_pdf": bool(document.stamped_pdf_key),
            "student_number": student.student_number if student else None,
        },
        "access": access_summary(document),
        "qr": {"verify_url": f"{settings.VERIFY_BASE_URL}/{quote(document.public_document_id, safe='')}"},
        "timeline": timeline,
        "checks": {
            "total": sum(outcomes.values()),
            "last_checked_at": last_checked.isoformat() if last_checked else None,
            "by_outcome": outcomes,
        },
    }
