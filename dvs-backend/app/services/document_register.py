"""Daily check that every signed document was issued through DDVS.

Someone who holds both the database and an institution's signing key could add a document straight into the
database, or re-sign an existing one, and it would verify. What they cannot also do is write the matching audit
entry: that needs the separate AUDIT_HMAC_KEY, and an entry written without it breaks the hash chain, which the same
daily job checks. So when a document is signed, its audit entry records a fingerprint of the signature, and once a
day every signed document is compared with those entries.

Issuance entries written before fingerprints were recorded only prove that the document was issued, not with which
signature; such documents are checked for presence only.
"""
from __future__ import annotations

import hashlib
import json
import logging
from html import escape

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document
from app.models.logs import AuditLog

logger = logging.getLogger(__name__)

ISSUANCE_ACTIONS = ("document.create", "document.approve", "admin.document.force_approve")
_SHOWN = 10  # document numbers listed in the alert; the count covers the rest


def signature_fingerprint(signature: str) -> str:
    return hashlib.sha256(signature.encode("utf-8")).hexdigest()


def issuance_metadata(signature: str | None) -> dict:
    """What a signing audit entry adds so the daily check can recognise the signature later."""
    return {"signature_sha256": signature_fingerprint(signature)} if signature else {}


def _issuance_records(db: Session) -> tuple[dict[str, set[str]], set[str]]:
    fingerprints: dict[str, set[str]] = {}
    older: set[str] = set()
    rows = db.query(AuditLog.target_id, AuditLog.action, AuditLog.metadata_json).filter(
        AuditLog.action.in_(ISSUANCE_ACTIONS)
    )
    for target_id, action, metadata_json in rows.yield_per(5000):
        try:
            metadata = json.loads(metadata_json or "{}")
        except ValueError:
            metadata = {}
        if metadata.get("signature_sha256"):
            fingerprints.setdefault(target_id, set()).add(metadata["signature_sha256"])
        elif action != "document.create" or metadata.get("status") == "active":
            # Written before fingerprints existed. A submission waiting for approval is not an issuance.
            older.add(target_id)
    return fingerprints, older


def check_document_register(db: Session) -> dict:
    """Compare every signed document with the issuance entries in the audit trail, and alert on a mismatch."""
    fingerprints, older = _issuance_records(db)
    unrecorded: list[str] = []
    resigned: list[str] = []
    checked = 0
    signed = db.query(Document.public_document_id, Document.signature).filter(Document.signature.isnot(None))
    for public_id, signature in signed.yield_per(5000):
        checked += 1
        recorded = fingerprints.get(public_id)
        if recorded:
            if signature_fingerprint(signature) not in recorded:
                resigned.append(public_id)
        elif public_id not in older:
            unrecorded.append(public_id)

    problems: list[str] = []
    if unrecorded:
        problems.append(
            f"{len(unrecorded)} signed document(s) have no issuance entry in the audit trail, so they were not issued "
            f"through DDVS: {', '.join(unrecorded[:_SHOWN])}"
        )
    if resigned:
        problems.append(
            f"{len(resigned)} document(s) carry a signature that differs from the one recorded when they were issued: "
            f"{', '.join(resigned[:_SHOWN])}"
        )
    if problems:
        logger.error("DOCUMENT REGISTER PROBLEM: %s", " | ".join(problems))
        _alert(db, problems)
    return {"ok": not problems, "problems": problems, "checked": checked}


def _alert(db: Session, problems: list[str]) -> None:
    from app.services.outbox_service import queue_transactional_email

    items = "".join(f"<li>{escape(p)}</li>" for p in problems)
    body = (
        "<p>The daily check of signed documents found documents that the audit trail does not account for:</p>"
        f"<ul>{items}</ul>"
        "<p>Treat this as a possible forgery with a stolen signing key. Do not delete anything. Revoke the documents "
        "listed if they are not genuine, rotate the institution's signing key, and compare with the latest backup.</p>"
    )
    queue_transactional_email(
        db, settings.SUPER_ADMIN_EMAIL, "ACTION REQUIRED: DDVS found unaccounted signed documents", body,
        {"kind": "document_register_check_failed"},
    )
