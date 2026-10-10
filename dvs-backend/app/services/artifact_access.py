"""
T05 — Single authoritative artifact-access policy for every PDF route.

All PDF/artifact access decisions (public, staff, holder) go through this module.
No route may serve a protected artifact without calling `check_pdf_access` first.

Access tiers:
  - PUBLIC   : unrestricted stamped PDF when institution allows it and document is active.
  - HOLDER   : additionally requires a valid proof-access token (OTP/PIN unlock).
  - STAFF    : institution staff with an authenticated session bypass proof-unlock but still
               require document ownership (same institution_id).
  - REVOKED  : no PDF access regardless of caller; 403 always.

Integrity mismatch (hash != stored hash) always returns 409, never 404, so callers
cannot infer anything from storage errors.
"""
from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from enum import Enum

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus


class _CallerKind(str, Enum):
    public = "public"
    holder = "holder"   # bearer of a valid proof-access token
    staff = "staff"     # authenticated institution staff


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


# ─── Internal helpers ────────────────────────────────────────────────────────

def _fetch_document(db: Session, public_document_id: str) -> Document:
    """Fetch document with institution pre-loaded. Raises 404 when not found."""
    from sqlalchemy.orm import joinedload
    row = (
        db.query(Document)
        .options(joinedload(Document.institution))
        .filter(
            Document.public_document_id == public_document_id,
            Document.deleted_at.is_(None),
        )
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    return row


def _assert_issuer_active(row: Document) -> None:
    """Block every PDF route when the issuing institution is not approved."""
    inst = row.institution
    if not inst or inst.status != InstitutionStatus.approved:
        raise HTTPException(
            status_code=403,
            detail="The issuing institution is not currently active on this platform.",
        )


def _assert_document_accessible(row: Document) -> None:
    """Raise 403 for non-active documents (revoked, disputed, expired)."""
    if row.status == DocumentStatus.revoked:
        raise HTTPException(status_code=403, detail="This document has been revoked.")
    if row.status == DocumentStatus.disputed:
        raise HTTPException(status_code=403, detail="This document is under dispute.")
    if row.status == DocumentStatus.pending_approval:
        raise HTTPException(status_code=403, detail="This document has not been approved yet.")
    if row.status == DocumentStatus.expired:
        raise HTTPException(status_code=403, detail="This document has expired.")

    # Runtime expiry guard (document may have expired since last status update)
    if row.expires_at:
        expires = (
            row.expires_at
            if row.expires_at.tzinfo
            else row.expires_at.replace(tzinfo=timezone.utc)
        )
        if expires <= _now_utc():
            raise HTTPException(status_code=403, detail="This document has expired.")


def _assert_pdf_available(row: Document) -> None:
    """Raise 404 when no stamped PDF has been stored."""
    if not row.stamped_pdf_key:
        raise HTTPException(status_code=404, detail="No PDF is available for this document.")


def _assert_institution_allows_public_pdf(row: Document) -> None:
    """Enforce institution-level public PDF policy."""
    if not getattr(row.institution, "allow_public_pdf", True):
        raise HTTPException(
            status_code=403,
            detail="The issuing institution has restricted public PDF access.",
        )


def _assert_proof_token_valid(public_document_id: str, token: str | None) -> None:
    """Require a valid proof-access token when the document is proof-locked."""
    from app.services.otp_service import validate_proof_access_token
    if not validate_proof_access_token(public_document_id, token):
        raise HTTPException(
            status_code=403,
            detail="A valid one-time verification code is required to access this document.",
        )


def _assert_staff_owns_document(row: Document, institution_id) -> None:
    """Staff may only download PDFs belonging to their institution."""
    if str(row.institution_id) != str(institution_id):
        raise HTTPException(status_code=403, detail="Access denied: document belongs to another institution.")


def _read_pdf_bytes(row: Document) -> bytes:
    """Read PDF bytes from storage and verify integrity. Returns bytes on success."""
    from app.services.storage import storage, stamped_storage_key
    expected_hash = getattr(row, "stamped_file_sha256", None)
    if not expected_hash:
        raise HTTPException(status_code=409, detail="Official PDF has no registered integrity hash. Contact the issuing institution.")
    try:
        pdf_bytes = storage().read(stamped_storage_key(row.stamped_pdf_key))
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        raise HTTPException(status_code=503, detail="Document storage is temporarily unavailable.")

    if hashlib.sha256(pdf_bytes).hexdigest() != expected_hash:
        # 409 Conflict: bytes are present but contents don't match what was certified.
        raise HTTPException(
            status_code=409,
            detail="Official PDF integrity check failed. The stored file does not match its registered hash.",
        )
    return pdf_bytes


# ─── Public API ──────────────────────────────────────────────────────────────

def check_pdf_access(
    db: Session,
    public_document_id: str,
    *,
    proof_access_token: str | None = None,
    staff_institution_id=None,
    holder_email: str | None = None,
) -> bytes:
    """Authoritative PDF access gate — call this from every route that serves a PDF.

    Args:
        db: Active database session.
        public_document_id: The document's public identifier.
        proof_access_token: Short-lived HMAC token from OTP/PIN unlock (public/holder access).
        staff_institution_id: UUID of the calling staff member's institution (staff access only).
                              When provided, proof_access_token is not required.
        holder_email: Identity supplied by the authenticated holder dependency,
                      never an unverified query/body parameter. Public PDF policy
                      does not restrict a holder's own credential.

    Returns:
        PDF bytes on success.

    Raises:
        HTTPException 404 when not found or no PDF available.
        HTTPException 403 when access is not permitted.
        HTTPException 409 when integrity check fails.
        HTTPException 503 when storage is unavailable.
    """
    row = _fetch_document(db, public_document_id)

    # Re-check authoritative trust state — never rely on caller-supplied cached status.
    _assert_issuer_active(row)
    _assert_document_accessible(row)
    _assert_pdf_available(row)

    if staff_institution_id is not None:
        # Staff access: ownership check only, no proof token required.
        _assert_staff_owns_document(row, staff_institution_id)
    elif holder_email is not None:
        if not (row.holder_email == holder_email or (row.student and row.student.email == holder_email)):
            raise HTTPException(status_code=403, detail="Access denied. You do not own this document.")
    else:
        # Public / holder access: institution must allow public PDF.
        _assert_institution_allows_public_pdf(row)

        # Proof-locked documents require a valid short-lived proof-access token.
        from app.services.verification_service import document_requires_proof_unlock
        if document_requires_proof_unlock(row):
            _assert_proof_token_valid(public_document_id, proof_access_token)

    return _read_pdf_bytes(row)
