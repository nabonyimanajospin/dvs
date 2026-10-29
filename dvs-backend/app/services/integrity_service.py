"""The tamper check: re-check issued documents against what was signed.

Verifying a document already runs these checks for that one document. This runs them over an institution's
issued documents on demand, so a changed file, a record edited behind the system's back, a missing signature,
or a blank original is found by the institution before anyone else finds it.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.signing import signed_record_mismatches
from app.services.storage import storage
from app.services.upload_validation import pdf_is_blank
from app.services.verification_service import (
    OUTCOME_STORAGE_UNAVAILABLE,
    _issued_authenticity,
)

MAX_PER_RUN = 200
# Documents that are live credentials. Revoked documents are already not trusted, and pending ones are not issued.
CHECKED_STATUSES = (DocumentStatus.active, DocumentStatus.disputed, DocumentStatus.expired)


def _tamper_explanation(row: Document, reason: str) -> str:
    """The check's reason, plus what the record's own history says, so a person can tell the likely cause."""
    changed = signed_record_mismatches(row)
    if changed:
        names = ", ".join(field.replace("_", " ") for field in changed)
        return (
            f"{reason} Changed since signing: {names}. DDVS never edits an issued document, so this was changed "
            "directly in the database. Find out who changed it; to correct a document, reissue it."
        )
    if getattr(row, "last_modified_at", None):
        history = f"The record was edited on {row.last_modified_at:%d %b %Y} after it was signed, which would explain it."
    else:
        history = (
            "No edit of this record is recorded. The usual causes are that it was signed with a signing key this institution "
            "no longer has on record, or that the record or file was changed directly in storage."
        )
    return f"{reason} {history}"


def _finding(row: Document, kind: str, reason: str) -> dict:
    return {
        "public_document_id": row.public_document_id,
        "holder_name": row.holder_name,
        "document_type": row.document_type,
        "issue_year": row.issue_year,
        "status": row.status.value,
        "kind": kind,  # tampered | unreadable | blank
        "reason": reason,
    }


def run_integrity_check(db: Session, actor: User, *, offset: int = 0, limit: int = 100) -> dict:
    """Check one page of this institution's issued documents, oldest first. Nothing is changed or revoked."""
    limit = max(1, min(int(limit), MAX_PER_RUN))
    offset = max(0, int(offset))
    base = db.query(Document).filter(
        Document.institution_id == actor.institution_id,
        Document.deleted_at.is_(None),
        Document.status.in_(CHECKED_STATUSES),
    )
    total = base.count()
    rows = base.order_by(Document.created_at.asc(), Document.id.asc()).offset(offset).limit(limit).all()

    now = datetime.now(timezone.utc)
    findings: list[dict] = []
    fine = 0
    record_only = 0
    for row in rows:
        row.file_hash_checked_at = None  # read the stored file again; do not trust "checked recently"
        result = _issued_authenticity(row, now)
        if result is not None:
            if result["status"] == OUTCOME_STORAGE_UNAVAILABLE:
                findings.append(_finding(row, "unreadable", "The stored file could not be read just now. Run the check again shortly."))
            else:
                findings.append(_finding(row, "tampered", _tamper_explanation(row, result["reason"])))
            continue
        original_key = getattr(row, "file_object_key", None)
        if original_key:
            try:
                blank = pdf_is_blank(storage().read(original_key))
            except Exception:
                blank = False  # an unreadable original is reported by the file check above, not guessed here
            if blank:
                findings.append(_finding(
                    row, "blank",
                    "The original PDF behind this document is blank: no page shows any text, image or drawing. "
                    "It should not have been issued. Review it and revoke it if it is not genuine.",
                ))
                continue
        if not original_key and not getattr(row, "stamped_pdf_key", None):
            record_only += 1  # no file is stored for it, so only its record and signature could be checked
        fine += 1

    db.commit()  # keeps the fresh "file checked" times
    checked_up_to = offset + len(rows)
    counts = {
        "checked": len(rows),
        "fine": fine,
        "record_only": record_only,
        "tampered": sum(1 for item in findings if item["kind"] == "tampered"),
        "blank": sum(1 for item in findings if item["kind"] == "blank"),
        "unreadable": sum(1 for item in findings if item["kind"] == "unreadable"),
    }
    write_audit_log(
        db, action="integrity.check_run", target_type="institution", target_id=str(actor.institution_id),
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"offset": offset, **counts},
    )
    db.commit()
    return {
        "total": total,
        "offset": offset,
        "next_offset": checked_up_to if checked_up_to < total else None,
        **counts,
        "findings": findings,
        "checked_at": now.isoformat(),
    }
