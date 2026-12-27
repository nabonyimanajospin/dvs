"""How a holder's full details are opened: a one-time code sent to an email, or a six-digit PIN.

A public check never shows the full name, the grades or the PDF without one of the two. Every new document must
therefore have an email (its own, or its linked student's) or a PIN. Documents issued before that rule may have
neither: they still verify, their details stay masked, and the institution is asked to add one here.

Neither the email nor the PIN is part of what is signed, so adding one never touches the signature, the snapshot
or the issued PDF.
"""
from __future__ import annotations

import hashlib
import secrets
from typing import Any

from fastapi import HTTPException
from sqlalchemy import and_, exists, func, or_
from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.models.student import Student
from app.models.user import User
from app.services.audit import write_audit_log

ACCESS_REQUIRED_MESSAGE = (
    "Add the holder's email, or create a PIN for a holder without one. "
    "The holder needs one of them to open the full details."
)


def unlock_email(row: Any) -> str | None:
    """The address a one-time code goes to: the document's own email, otherwise the linked student's."""
    student = getattr(row, "student", None)
    return getattr(row, "holder_email", None) or (getattr(student, "email", None) if student else None) or None


def new_pin() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_pin(pin: str) -> str:
    return hashlib.sha256(pin.strip().encode()).hexdigest()


def require_holder_access(*, holder_email: str | None, student: Any, pin_hash: str | None) -> None:
    """Refuse a new document whose details nobody could ever open."""
    student_email = getattr(student, "email", None) if student else None
    if not ((holder_email and holder_email.strip()) or student_email or pin_hash):
        raise HTTPException(status_code=422, detail=ACCESS_REQUIRED_MESSAGE)


def without_access():
    """SQL condition: documents that have no email, no PIN and no linked student with an email."""
    return and_(
        or_(Document.holder_email.is_(None), func.trim(Document.holder_email) == ""),
        Document.verification_pin_hash.is_(None),
        ~exists().where(and_(Student.id == Document.student_id, Student.email.isnot(None), Student.email != "")),
    )


def access_summary(row: Document) -> dict[str, bool]:
    has_email, has_pin = bool(unlock_email(row)), bool(row.verification_pin_hash)
    return {"email": has_email, "pin": has_pin, "missing": not (has_email or has_pin)}


def add_holder_access(db: Session, actor: User, row: Document, *, holder_email: str | None, create_pin: bool) -> str | None:
    """Give a document without an email a way to be opened. Returns the PIN, which is shown this once only.

    A document that already has an email is refused: changing where the codes go would hand someone else the
    holder's details. A PIN may be created again, because a lost PIN cannot be looked up.
    """
    if bool(holder_email) == bool(create_pin):
        raise HTTPException(status_code=422, detail="Give an email address or ask for a PIN, one of the two.")
    db.refresh(row, with_for_update=True)
    if unlock_email(row):
        raise HTTPException(status_code=409, detail="This document already has an email address for its holder.")

    pin = None
    if holder_email:
        row.holder_email = holder_email
    else:
        pin = new_pin()
        row.verification_pin_hash = hash_pin(pin)
    write_audit_log(
        db,
        action="document.add_holder_access",
        target_type="document",
        target_id=row.public_document_id,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        # What was added, never the address or the PIN itself.
        metadata={"institution_id": str(row.institution_id), "method": "email" if holder_email else "pin"},
    )
    db.commit()
    db.refresh(row)

    if holder_email and row.status == DocumentStatus.active:
        from app.services.document_service import _queue_issued_notice

        _queue_issued_notice(
            db,
            holder_name=row.holder_name,
            to_email=holder_email,
            public_document_id=row.public_document_id,
            institution_name=row.institution.name,
            document_type=row.document_type,
        )
    return pin
