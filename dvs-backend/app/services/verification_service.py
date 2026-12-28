import hmac
import json
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.models.logs import VerificationLog
from app.services.evidence_metadata import (
    compute_clearance_status,
    compute_membership_status,
    metadata_canonical_hash,
)
from app.services.file_integrity import sha256_bytes
from app.services.holder_access import hash_pin, unlock_email
from app.services.otp_service import issue_proof_access_token
from app.services.signing import (
    signed_record_mismatches,
    snapshot_diverged_fields,
    verify_signature_for_institution,
)
from app.services.storage import stamped_storage_key, storage
from app.services.verify_cache import invalidate_verify_cache

# Outcome constants — use these everywhere instead of raw strings
OUTCOME_VERIFIED = "VERIFIED"
OUTCOME_NOT_FOUND = "NOT_FOUND"
OUTCOME_REVOKED = "REVOKED"
OUTCOME_REPLACED = "REPLACED"
OUTCOME_DISPUTED = "DISPUTED"
OUTCOME_EXPIRED = "EXPIRED"
OUTCOME_TAMPERED = "TAMPERED"
OUTCOME_STORAGE_UNAVAILABLE = "STORAGE_UNAVAILABLE"
OUTCOME_ISSUER_SUSPENDED = "ISSUER_SUSPENDED"
OUTCOME_ISSUER_ARCHIVED = "ISSUER_ARCHIVED"
OUTCOME_KEY_REVOKED = "KEY_REVOKED"
ARCHIVED_VERIFIER_SENTENCE = (
    "Authentic as issued. The issuer is archived and no longer on the platform, "
    "so this credential can't be confirmed as current."
)
FILE_HASH_CHECK_TTL = timedelta(hours=getattr(settings, "FILE_HASH_CHECK_TTL_HOURS", 24))
DUPLICATE_VERIFICATION_WINDOW = timedelta(seconds=15)
# How a check was made, as recorded in the verification log. "link" is a link opened directly: the QR code printed
# on a paper (read by a phone's camera) or a link someone shared. "qr" is the scanner inside the DDVS page.
VERIFICATION_METHODS = frozenset({"id", "qr", "link", "file", "api"})

def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _as_aware_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _official_file_hash(row: Document) -> str | None:
    """Hash of the official verifiable artifact (stamped PDF when present)."""
    return getattr(row, "stamped_file_sha256", None) or getattr(row, "file_sha256", None)


def _stamped_storage_key(stamped_pdf_key: str) -> str:
    """Compatibility wrapper — prefer ``storage.stamped_storage_key`` for new code."""
    return stamped_storage_key(stamped_pdf_key)

def _stored_file_hash_is_valid(row: Document, checked_at: datetime) -> bool | None:
    """Return True/False for official file integrity, or None when no file is registered.

    Prefers the stamped PDF (the public credential). Falls back to the original
    upload only when no stamped artifact exists yet.

    Raises RuntimeError when storage cannot be read (caller must not treat as tamper).
    """
    stamped_key = getattr(row, "stamped_pdf_key", None)
    stamped_hash = getattr(row, "stamped_file_sha256", None)
    if stamped_key and stamped_hash:
        object_key = _stamped_storage_key(stamped_key)
        expected_hash = stamped_hash
    elif getattr(row, "file_object_key", None) and getattr(row, "file_sha256", None):
        object_key = row.file_object_key
        expected_hash = row.file_sha256
    else:
        return None

    last_checked_at = _as_aware_utc(row.file_hash_checked_at)
    if last_checked_at and checked_at - last_checked_at < FILE_HASH_CHECK_TTL:
        return row.file_hash_check_failed_at is None

    try:
        actual_bytes = storage().read(object_key)
        actual_hash = sha256_bytes(actual_bytes)
        if actual_hash != expected_hash:
            row.file_hash_check_failed_at = checked_at.replace(tzinfo=None)
            return False
        row.file_hash_checked_at = checked_at.replace(tzinfo=None)
        row.file_hash_check_failed_at = None
        return True
    except Exception as exc:
        raise RuntimeError("storage_unavailable") from exc


def _student_data(row: Document) -> dict:
    """Return student and academic record data if the document is linked to a student."""
    if not row.student:
        return {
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
        # V07: Removed raw student_id (UUID) to prevent internal system IDs from leaking to verifiers.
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


def _stamped_pdf_available(row: Document) -> bool:
    return bool(
        row.stamped_pdf_key
        and getattr(row.institution, "allow_public_pdf", True)
    )


def _find_recent_verification_log(
    db: Session,
    public_document_id: str,
    requester_ip: str,
    checked_at: datetime,
) -> VerificationLog | None:
    # Ensure naive UTC datetime comparison for SQL column compatibility
    naive_checked_at = checked_at.replace(tzinfo=None) if checked_at.tzinfo else checked_at
    cutoff = naive_checked_at - DUPLICATE_VERIFICATION_WINDOW
    recent_log = (
        db.query(VerificationLog)
        .filter(
            VerificationLog.public_document_id == public_document_id,
            VerificationLog.requester_ip == requester_ip,
            VerificationLog.checked_at >= cutoff,
        )
        .order_by(VerificationLog.checked_at.desc())
        .first()
    )
    if recent_log is None or not isinstance(recent_log, VerificationLog):
        return None
    return recent_log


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


def _mask_name(name: str | None) -> str | None:
    if not name:
        return None
    words = name.strip().split()
    masked_words = []
    for word in words:
        if len(word) <= 1:
            masked_words.append(word)
        elif len(word) == 2:
            masked_words.append(word[0] + "*")
        else:
            masked_words.append(word[0] + "*" * (len(word) - 1))
    return " ".join(masked_words)


def _base_doc_data(row: Document, lock_details: bool = True) -> dict:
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
    pdf_available = _stamped_pdf_available(row)
    has_pdf = pdf_available
    has_academic_records = bool(row.student and row.student.academic_records)
    otp_available = bool(unlock_email(row))

    if lock_details:
        student_data = {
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
            f"/api/v1/verification/{quote(row.public_document_id, safe='')}/pdf"
            if pdf_available
            else None
        )
        evidence_meta = meta

    department_mismatch = False
    if not lock_details and row.student and row.department:
        doc_dept = row.department.strip().lower()
        stu_dept = (row.student.department or "").strip().lower()
        stu_prog = (row.student.program or "").strip().lower()
        if doc_dept and (doc_dept != stu_dept and doc_dept not in stu_prog and stu_prog not in doc_dept):
            department_mismatch = True

    snap = None
    snap_ver = getattr(row, "snapshot_version", None)
    if snap_ver and snap_ver >= 2 and getattr(row, "credential_snapshot", None):
        try:
            snap = json.loads(row.credential_snapshot)
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            pass

    return {
        "public_document_id": row.public_document_id,
        "holder_name": _mask_name(row.holder_name) if lock_details else (snap.get("holder_name", row.holder_name) if snap else row.holder_name),
        "document_type": ((snap.get("document_type") if snap else None) or row.document_type or "").title() or None,
        "department": (snap.get("department", row.department) if snap else row.department) if not lock_details else None,
        "issue_year": snap.get("issue_year", row.issue_year) if snap else row.issue_year,
        "grade_class": (snap.get("grade_class", row.grade_class) if snap else row.grade_class) if not lock_details else None,
        "evidence_type": snap.get("evidence_type", evidence_type) if snap else evidence_type,
        "document_metadata": evidence_meta,
        "membership_status": membership_status,
        "clearance_status": clearance_status,
        "department_mismatch": department_mismatch,
        # Branding
        **_institution_branding(row),
        # PDF — only expose URL if institution allows it
        "stamped_pdf_url": stamped_pdf_url,
        # Public hash is the official stamped credential when available.
        "file_sha256": (_official_file_hash(row) if not lock_details else None),
        "created_at": row.created_at.isoformat(),
        "last_modified_at": row.last_modified_at.isoformat() if row.last_modified_at else None,
        # Confidence indicator booleans
        "has_pdf": has_pdf,
        "has_academic_records": has_academic_records,
        "otp_available": otp_available,
        "pin_available": bool(row.verification_pin_hash),
        "details_locked": lock_details,
        **{**student_data, "academic_records": snap.get("academic_records", student_data.get("academic_records", [])) if snap and not lock_details else student_data.get("academic_records", [])},
    }


def _cached_result_still_authoritative(
    db: Session, public_document_id: str, cached: dict
) -> bool:
    """T04 — Re-check that the cached verification outcome still reflects the real document
    and institution state.

    Returns True when the cached result can be served safely.
    Returns False (and invalidates the cache) when the authoritative state has changed.
    This is deliberately a minimal DB read (only status columns, no joins).
    """

    try:
        # Fetch only the two status fields we need — avoids a full ORM load.
        row = (
            db.query(Document.status, Document.institution_id)
            .filter(Document.public_document_id == public_document_id, Document.deleted_at.is_(None))
            .first()
        )
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        # If we can't check, do not serve the cache — force the full path.
        invalidate_verify_cache(public_document_id)
        return False

    if row is None:
        # Document was deleted after caching.
        invalidate_verify_cache(public_document_id)
        return False

    doc_status, inst_id = row

    # If the live status doesn't match the cached outcome, the state changed.
    cached_status = cached.get("status")
    live_map = {
        "active": OUTCOME_VERIFIED,
        "revoked": OUTCOME_REVOKED,
        "disputed": OUTCOME_DISPUTED,
        "expired": OUTCOME_EXPIRED,
        "pending_approval": OUTCOME_NOT_FOUND,
    }
    expected_cached_outcome = live_map.get(str(doc_status))
    if expected_cached_outcome == OUTCOME_REVOKED and cached_status == OUTCOME_REPLACED:
        expected_cached_outcome = OUTCOME_REPLACED
    if expected_cached_outcome and cached_status != expected_cached_outcome:
        invalidate_verify_cache(public_document_id)
        return False

    # A cached VERIFIED result must not outlive suspension, archive, or key revocation.
    if inst_id:
        from app.models.institution import Institution
        inst_row = (
            db.query(Institution.status, Institution.signing_key_state)
            .filter(Institution.id == inst_id)
            .first()
        )
        inst_status = inst_row[0] if inst_row else None
        key_state = inst_row[1] if inst_row else None
        if str(key_state) == "revoked" or str(inst_status) in (
            str(InstitutionStatus.suspended),
            str(InstitutionStatus.archived),
        ):
            invalidate_verify_cache(public_document_id)
            return False
        if cached_status == OUTCOME_VERIFIED and str(inst_status) != str(InstitutionStatus.approved):
            invalidate_verify_cache(public_document_id)
            return False

    return True


def _snapshot_belongs_to(row: Document, snapshot_json: str) -> bool:
    """The signed snapshot must name this very document, or it was transplanted."""
    try:
        return json.loads(snapshot_json).get("public_document_id") == row.public_document_id
    except (ValueError, TypeError, AttributeError):
        return False


def _issued_authenticity(row: Document, checked_at: datetime) -> dict | None:
    """Signature and file-hash checks for an issued document.

    Returns a terminal TAMPERED or STORAGE_UNAVAILABLE result, or None when
    the record still matches what was signed.
    """
    try:
        file_hash_valid = _stored_file_hash_is_valid(row, checked_at)
    except RuntimeError:
        return {
            "status": OUTCOME_STORAGE_UNAVAILABLE,
            "reason": (
                "The registry could not read the stored credential file right now. "
                "This is a temporary system issue — try again shortly. "
                "It does not mean the document was tampered with."
            ),
            "public_document_id": row.public_document_id,
        }

    if file_hash_valid is False:
        return {
            "status": OUTCOME_TAMPERED,
            "reason": "The PDF file for this document does not match its registered hash. The file may have been replaced. Do not trust this document.",
            "public_document_id": row.public_document_id,
        }
    if not row.signature:
        return {
            "status": OUTCOME_TAMPERED,
            "reason": (
                "This document record is missing a digital signature and cannot be "
                "cryptographically verified. Do not trust this document."
            ),
            "public_document_id": row.public_document_id,
        }

    meta_hash = metadata_canonical_hash(row.document_metadata or {})
    official_hash = _official_file_hash(row)
    snap_ver = getattr(row, "snapshot_version", None)
    snap_json = getattr(row, "credential_snapshot", None)
    is_v2 = snap_ver is not None and snap_ver >= 2 and snap_json
    sig_valid = verify_signature_for_institution(
        institution=row.institution,
        public_document_id=row.public_document_id,
        holder_name=row.holder_name,
        document_type=row.document_type,
        department=row.department,
        issue_year=row.issue_year,
        signature_b64=row.signature,
        file_sha256=official_hash,
        metadata_hash=meta_hash,
        credential_snapshot=snap_json,
        snapshot_version=snap_ver,
    )
    if (
        not sig_valid
        and not is_v2
        and getattr(row, "stamped_file_sha256", None)
        and getattr(row, "file_sha256", None)
        and row.file_sha256 != row.stamped_file_sha256
    ):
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
        )
    if sig_valid and is_v2 and not _snapshot_belongs_to(row, snap_json):
        # A valid signature over someone else's snapshot (copied onto this record) proves nothing.
        sig_valid = False
    if not sig_valid:
        return {
            "status": OUTCOME_TAMPERED,
            "reason": "This document record has been tampered with. The digital signature does not match. Do not trust this document.",
            "public_document_id": row.public_document_id,
        }
    if is_v2 and signed_record_mismatches(row):
        # The signature is good, but the record beside it no longer says what was signed: someone changed the
        # row directly (an expiry date, a file fingerprint, the evidence details...). Which fields changed is
        # for the institution's integrity check, not for the public.
        return {
            "status": OUTCOME_TAMPERED,
            "reason": (
                "This document's record was changed after the institution signed it, "
                "so it no longer matches what was issued. Do not trust this document."
            ),
            "public_document_id": row.public_document_id,
        }
    return None


def find_replacement(db: Session, row: Document) -> Document | None:
    """The issued document that replaced this one through the correction flow, if there is one.

    A reissue writes the old document's ID into the new document's signed metadata ("reissue_of"), so the link
    is part of what the institution signed, and it exists for every reissue ever made. A replacement still
    waiting for approval is not shown: until it is issued, the public must not learn that its ID exists.
    """
    candidate = (
        db.query(Document)
        .filter(
            Document.institution_id == row.institution_id,
            Document.document_metadata["reissue_of"].as_string() == row.public_document_id,
            Document.public_document_id != row.public_document_id,
            Document.deleted_at.is_(None),
            Document.status != DocumentStatus.pending_approval,
        )
        .order_by(Document.created_at.desc())
        .first()
    )
    # A document never replaces itself, whatever a query layer hands back.
    if candidate is None or getattr(candidate, "public_document_id", None) == row.public_document_id:
        return None
    return candidate


NOT_FOUND_REASON = (
    "This Document ID was not found on DDVS. "
    "This document has not been registered or saved on this platform."
)

# One notice per document and outcome per hour. Verification is public, so without this a busy page (or a
# script) would turn every visit into an email to the institution or to support.
NOTICE_COOLDOWN = timedelta(hours=1)


def _notice_already_sent_recently(db: Session, public_document_id: str, outcome: str, checked_at: datetime) -> bool:
    since = (checked_at - NOTICE_COOLDOWN).replace(tzinfo=None)
    return (
        db.query(VerificationLog.id)
        .filter(
            VerificationLog.public_document_id == public_document_id,
            VerificationLog.outcome == outcome,
            VerificationLog.checked_at >= since,
        )
        .first()
        is not None
    )


MAX_DOCUMENT_ID_LENGTH = 80  # the width of the database column


def is_plausible_document_id(value: str) -> bool:
    """A real ID is short and printable. Anything else cannot match a document and must never reach the database
    (a NUL character or a 5,000-character ID made the database refuse the query, which showed up as a server error)."""
    return 0 < len(value) <= MAX_DOCUMENT_ID_LENGTH and value.isprintable()


def resolve_typed_document_id(db: Session, typed: str) -> str:
    """The number to look up for what a person typed. DDVS numbers are in capitals, and people type them in small letters.

    A number that matches exactly always wins, because an institution's own numbers may contain small letters.
    A document still waiting for approval is never matched here: changing the number would reveal that it exists.
    """
    capitals = typed.upper()
    if capitals == typed or not is_plausible_document_id(capitals):
        return typed

    def exists(value: str, *conditions) -> bool:
        return db.query(Document.id).filter(
            Document.public_document_id == value, Document.deleted_at.is_(None), *conditions
        ).first() is not None

    if exists(typed) or not exists(capitals, Document.status != DocumentStatus.pending_approval):
        return typed
    return capitals


def verify_document_and_log(
    db: Session,
    public_document_id: str,
    requester_ip: str,
    user_agent: str | None,
    pin: str | None = None,
    otp_unlocked: bool = False,
    method: str | None = None,
) -> dict:
    # Individual verdicts depend on live issuer, privacy, expiry and claim state.
    # Do not serve cached proof until every relevant mutation has a version key.

    method = method if method in VERIFICATION_METHODS else None

    if not is_plausible_document_id(public_document_id):
        # The same answer as an unknown ID, with no database work and no log entry for junk.
        shown = "".join(ch for ch in public_document_id[:MAX_DOCUMENT_ID_LENGTH] if ch.isprintable())
        return {"status": OUTCOME_NOT_FOUND, "reason": NOT_FOUND_REASON, "public_document_id": shown}

    checked_at = _now_utc()
    from sqlalchemy.orm import joinedload
    row = (
        db.query(Document)
        .options(
            joinedload(Document.institution),
            joinedload(Document.student),
        )
        .filter(
            Document.public_document_id == public_document_id,
            Document.deleted_at.is_(None),
        )
        .first()
    )

    if not row:
        db.add(VerificationLog(
            public_document_id=public_document_id,
            outcome=OUTCOME_NOT_FOUND,
            requester_ip=requester_ip,
            user_agent=user_agent,
            method=method,
        ))
        db.commit()
        return {
            "status": OUTCOME_NOT_FOUND,
            "reason": NOT_FOUND_REASON,
            "public_document_id": public_document_id,
        }

    # Issuer status is applied only after authenticity and document-level status.
    # A pending record was never issued, so it stays not-found even if the issuer
    # is later archived or suspended.

    # Draft / pending approval status check
    if row.status == DocumentStatus.pending_approval:
        db.add(VerificationLog(
            public_document_id=public_document_id,
            institution_id=row.institution_id,
            outcome=OUTCOME_NOT_FOUND,
            requester_ip=requester_ip,
            user_agent=user_agent,
            method=method,
        ))
        db.commit()
        # Same answer as an unknown id, so the public cannot find out which ids exist before release.
        return {
            "status": OUTCOME_NOT_FOUND,
            "reason": NOT_FOUND_REASON,
            "public_document_id": public_document_id,
        }

    # Everyone may see the status. The full name, grades and PDF need a one-time code or the PIN, for every document
    # and every outcome. A document with neither an email nor a PIN stays masked until its institution adds one.
    lock_details = True
    proof_access_token = None
    if otp_unlocked:
        lock_details = False
        proof_access_token = issue_proof_access_token(public_document_id)
    elif row.verification_pin_hash and pin:
        if hmac.compare_digest(hash_pin(pin), row.verification_pin_hash):
            lock_details = False
            proof_access_token = issue_proof_access_token(public_document_id)

    if unlock_email(row):
        otp_unlock_instruction = "Request a one-time access code to view the full proof details."
    elif row.verification_pin_hash:
        otp_unlock_instruction = "Enter the 6-digit Verification PIN to view the full proof details."
    else:
        otp_unlock_instruction = (
            "The holder's details are hidden. The institution has not yet set up a way to open them; please contact it."
        )

    authenticity_failure = _issued_authenticity(row, checked_at)
    if authenticity_failure is not None:
        outcome = authenticity_failure["status"]
        result = authenticity_failure
    elif row.expires_at and checked_at > row.expires_at.replace(tzinfo=timezone.utc):
        if row.status == DocumentStatus.active:
            row.status = DocumentStatus.expired
        outcome = OUTCOME_EXPIRED
        result = {
            "status": OUTCOME_EXPIRED,
            "reason": "This document was genuine but its validity period has ended. " + otp_unlock_instruction if lock_details else "This document was genuine but its validity period has ended.",
            **_base_doc_data(row, lock_details),
            "expires_at": row.expires_at.isoformat(),
        }
    elif row.status == DocumentStatus.revoked and (replacement := find_replacement(db, row)) is not None:
        # Withdrawn because a corrected version was issued: say so, and point to the document that now counts.
        outcome = OUTCOME_REPLACED
        result = {
            "status": OUTCOME_REPLACED,
            "reason": (
                "The institution issued a corrected version of this document, so this one is no longer valid. "
                "Check the new document instead."
            ),
            **_base_doc_data(row, lock_details),
            "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
            "replaced_by": replacement.public_document_id,
        }
    elif row.status == DocumentStatus.revoked:
        outcome = OUTCOME_REVOKED
        result = {
            "status": OUTCOME_REVOKED,
            "reason": "This document was revoked by the issuing institution. " + otp_unlock_instruction if lock_details else (row.revoke_reason or "This document has been revoked by the issuing institution."),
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
    elif row.status == DocumentStatus.active:
        key_state = getattr(row.institution, "signing_key_state", "active") if row.institution else "active"
        inst_status = getattr(row.institution, "status", None) if row.institution else None
        if key_state == "revoked":
            outcome = OUTCOME_KEY_REVOKED
            result = {
                "status": OUTCOME_KEY_REVOKED,
                "reason": (
                    "The issuer's signing key has been revoked. "
                    "This credential cannot be confirmed."
                ),
                "public_document_id": row.public_document_id,
                "signing_key_state": "revoked",
            }
        elif inst_status != InstitutionStatus.approved and inst_status != InstitutionStatus.archived:
            outcome = OUTCOME_ISSUER_SUSPENDED
            result = {
                "status": OUTCOME_ISSUER_SUSPENDED,
                "reason": (
                    "The issuing institution is not currently approved. "
                    "This credential cannot be relied upon until the institution is reinstated."
                ),
                "public_document_id": row.public_document_id,
            }
        elif inst_status == InstitutionStatus.archived:
            note = (getattr(row.institution, "archive_reason", None) or "").strip()
            outcome = OUTCOME_ISSUER_ARCHIVED
            result = {
                "status": OUTCOME_ISSUER_ARCHIVED,
                "reason": ARCHIVED_VERIFIER_SENTENCE,
                "archive_reason": note or None,
                **_base_doc_data(row, lock_details),
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "signature_verified": True,
                "signing_key_state": key_state,
            }
            if key_state == "retired":
                result["key_warning"] = (
                    "Notice: The document was signed with a key that has since been rotated and retired."
                )
        else:
            outcome = OUTCOME_VERIFIED
            diverged = snapshot_diverged_fields(row)
            result = {
                "status": OUTCOME_VERIFIED,
                "reason": otp_unlock_instruction if lock_details else None,
                **_base_doc_data(row, lock_details),
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "signature_verified": True,
                "signing_key_state": key_state,
                "snapshot_diverged_fields": diverged,
            }
            if key_state == "retired":
                result["key_warning"] = (
                    "Notice: The document was signed with a key that has since been rotated and retired."
                )
    else:
        outcome = OUTCOME_EXPIRED
        result = {
            "status": OUTCOME_EXPIRED,
            "reason": "This document is no longer valid.",
            **_base_doc_data(row, lock_details),
        }

    # Keep the token on an internal result key. The HTTP endpoint removes it
    # before serializing JSON and places it only in scoped HttpOnly cookies.
    # A withdrawn document needs it too: only then can its holder dispute the withdrawal. It never opens that
    # document's PDF, because check_pdf_access refuses every document that is not active.
    if proof_access_token and outcome in (OUTCOME_VERIFIED, OUTCOME_REVOKED) and not lock_details:
        result["_proof_access_token"] = proof_access_token

    recent_log = _find_recent_verification_log(db, public_document_id, requester_ip, checked_at)
    if recent_log is not None:
        # Persist integrity/expiry mutations made above before short-circuiting.
        db.commit()
        return result

    notify = not _notice_already_sent_recently(db, public_document_id, outcome, checked_at)

    if outcome == OUTCOME_TAMPERED and notify:
        # Q34: Use transactional outbox instead of fire-and-forget daemon thread.
        # The outbox entry is committed atomically with the verification log so the
        # alert cannot be silently lost if the process restarts mid-request.
        from app.core.config import settings as _cfg
        from app.services.outbox_service import queue_transactional_email
        tamper_body = (
            "<p>A document with a broken digital signature was detected during public verification.</p>"
            f"<ul><li><strong>Document ID:</strong> {public_document_id}</li>"
            f"<li><strong>Institution:</strong> {row.institution.name}</li>"
            f"<li><strong>Requester IP:</strong> {requester_ip}</li>"
            f"<li><strong>Time:</strong> {checked_at.isoformat()}</li></ul>"
            "<p>Please investigate immediately.</p>"
        )
        queue_transactional_email(
            db,
            recipient=_cfg.SUPPORT_EMAIL,
            subject=f"DDVS Security Alert: Tampered document detected - {public_document_id}",
            body=tamper_body,
            metadata={"type": "security_alert", "public_document_id": public_document_id},
        )

    db.add(VerificationLog(
        public_document_id=public_document_id,
        institution_id=row.institution_id,
        outcome=outcome,
        requester_ip=requester_ip,
        user_agent=user_agent,
        method=method,
        checked_at=checked_at.replace(tzinfo=None) if checked_at.tzinfo else checked_at,
    ))

    # Q34: Queue the institution verification notice via transactional outbox.
    # Previously this used a daemon thread which would be silently lost on restart.
    # A good check is the normal case and the institution can see it in its verification log; only a result it
    # may need to act on (revoked, tampered, expired, disputed...) is emailed.
    if notify and outcome != OUTCOME_VERIFIED and row.institution.official_email:
        from app.services.outbox_service import queue_transactional_email
        notice_body = (
            f"<p>A public verification was performed on document <strong>{row.public_document_id}</strong>.</p>"
            f"<ul><li><strong>Outcome:</strong> {outcome}</li>"
            f"<li><strong>Verifier IP:</strong> {requester_ip}</li>"
            f"<li><strong>Time:</strong> {checked_at.isoformat()}</li></ul>"
        )
        queue_transactional_email(
            db,
            recipient=row.institution.official_email,
            subject=f"DDVS: Verification notice for document {row.public_document_id}",
            body=notice_body,
            metadata={"type": "verification_notice", "public_document_id": row.public_document_id, "outcome": outcome},
        )

    db.commit()

    return result


def _backfill_stamped_pdf_hashes(db: Session) -> None:
    """
    Backfill stamped_file_sha256 for active/revoked/disputed documents that
    have stamped_pdf_key but stamped_file_sha256 is NULL.
    Reads the stamped PDF from storage, computes its SHA-256 hash, and saves it.
    """
    import logging
    logger = logging.getLogger(__name__)
    try:
        rows = (
            db.query(Document)
            .filter(
                Document.stamped_pdf_key != None,
                Document.stamped_file_sha256 == None,
            )
            .all()
        )
        if not rows:
            return

        logger.debug("Checking %d documents for stamped PDF hash backfill", len(rows))
        storage_backend = storage()
        updated_count = 0

        for row in rows:
            try:
                file_key = stamped_storage_key(row.stamped_pdf_key)
                if storage_backend.exists(file_key):
                    data = storage_backend.read(file_key)
                    row.stamped_file_sha256 = sha256_bytes(data)
                    updated_count += 1
                else:
                    logger.debug(
                        "Stamped file not found in storage for document %s: %s",
                        row.public_document_id,
                        file_key,
                    )
            except Exception as exc:
                logger.error(
                    "Failed to backfill stamped PDF hash for document %s: %s",
                    row.public_document_id,
                    exc,
                )

        if updated_count > 0:
            db.commit()
            logger.info("Successfully backfilled %d stamped PDF hashes", updated_count)
    except Exception as exc:
        logger.error("Error during stamped PDF hash backfill run: %s", exc)
