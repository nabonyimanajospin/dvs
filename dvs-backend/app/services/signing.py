"""
Digital signature service using Ed25519.
- On first startup, generates a key pair and saves to storage/keys/
- Private key is encrypted with SIGNING_KEY_PASSWORD from config
- Signs document records when created
- Verifies signatures during verification
"""
import base64
import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import (
    BestAvailableEncryption,
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
    load_pem_private_key,
    load_pem_public_key,
)
from sqlalchemy.orm import Session

from app.core.kms import get_kms_provider
from app.models.institution import Institution

KEYS_DIR = Path("./storage/keys")
PRIVATE_KEY_PATH = KEYS_DIR / "dvs_private.pem"
PUBLIC_KEY_PATH  = KEYS_DIR / "dvs_public.pem"

# ---------------------------------------------------------------------------
# T03 — Immutable credential snapshot
# ---------------------------------------------------------------------------

#: Current snapshot schema version.  Increment ONLY when adding new certified
#: fields; verification must handle all prior versions gracefully.
SNAPSHOT_VERSION = 2

#: Fields captured in a v1 snapshot (subset that is signed and certified).
#: Mutable profile/contact fields (student email, address, …) are deliberately
#: excluded — they are contextual, not issuer-certified.
_SNAPSHOT_FIELDS_V1 = (
    "public_document_id",
    "holder_name",
    "document_type",
    "department",
    "issue_year",
    "grade_class",
    "evidence_type",
    "expires_at",       # stored as ISO-8601 string or None
    "stamped_file_sha256",
    "file_sha256",
    "metadata_hash",    # pre-computed canonical hash of document_metadata
    "institution_code",
    "academic_records",
)


def freeze_credential_snapshot(
    *,
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    grade_class: str | None,
    evidence_type: str,
    expires_at: datetime | None,
    stamped_file_sha256: str | None,
    file_sha256: str | None,
    metadata_hash: str | None,
    institution_code: str,
    academic_records: list[dict] | None = None,
) -> str:
    """Return a deterministic JSON string of the certified credential claims.

    The returned string is stored in ``Document.credential_snapshot`` at
    approval time.  It must never be mutated afterward — corrections produce a
    new issuance.

    All string values are stripped/normalised the same way ``_canonical_document_payload``
    does, so the snapshot is consistent with what was signed.
    """
    snapshot = {
        "v": SNAPSHOT_VERSION,
        "public_document_id": public_document_id,
        "holder_name": holder_name.strip(),
        "document_type": document_type.strip().upper(),
        "department": department.strip(),
        "issue_year": int(issue_year),
        "grade_class": (grade_class.strip() if grade_class else None),
        "evidence_type": evidence_type.strip(),
        "expires_at": expires_at.isoformat() if expires_at else None,
        "stamped_file_sha256": stamped_file_sha256 or None,
        "file_sha256": file_sha256 or None,
        "metadata_hash": metadata_hash or None,
        "institution_code": institution_code.strip().upper(),
        "academic_records": academic_records or [],
    }
    return json.dumps(snapshot, sort_keys=True, separators=(",", ":"))


def snapshot_diverged_fields(document: Any) -> list[str]:
    """Compare a live Document row against its frozen snapshot.

    Returns a sorted list of field names whose live values differ from the
    certified snapshot. An empty list means nothing diverged (or there is no
    snapshot, i.e. a legacy document).

    Args:
        document: A ``Document`` ORM row (or any object with the expected attrs).
    """
    raw = getattr(document, "credential_snapshot", None)
    if not raw:
        return []  # legacy document — no snapshot to compare against

    try:
        snap = json.loads(raw)
    except (ValueError, TypeError):
        return []  # corrupt snapshot — treat as unknown, not as diverged

    version = snap.get("v", 0)
    if version != SNAPSHOT_VERSION:
        return []  # future schema — we can't compare it here

    institution_code = ""
    inst = getattr(document, "institution", None)
    if inst:
        institution_code = getattr(inst, "code", "") or ""

    expires_at = getattr(document, "expires_at", None)
    expires_iso = expires_at.isoformat() if expires_at else None

    live = {
        "public_document_id": document.public_document_id,
        "holder_name": (document.holder_name or "").strip(),
        "document_type": (document.document_type or "").strip().upper(),
        "department": (document.department or "").strip(),
        "issue_year": int(document.issue_year or 0),
        "grade_class": (document.grade_class.strip() if document.grade_class else None),
        "evidence_type": (document.evidence_type or "").strip(),
        "expires_at": expires_iso,
        "stamped_file_sha256": document.stamped_file_sha256 or None,
        "file_sha256": document.file_sha256 or None,
        "institution_code": institution_code.strip().upper(),
        "academic_records": [],
    }
    # Evidence metadata is signed through its hash; recompute it from the live row.
    from app.services.evidence_metadata import metadata_canonical_hash

    try:
        live["metadata_hash"] = metadata_canonical_hash(getattr(document, "document_metadata", None) or {})
    except Exception:  # unhashable live metadata: report nothing rather than guess
        pass

    student = getattr(document, "student", None)
    if student and getattr(student, "academic_records", None):
        live["academic_records"] = [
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
                student.academic_records,
                key=lambda r: (r.academic_year or "", r.course_name),
            )
        ]

    diverged = [
        field
        for field in live
        if field in snap and live[field] != snap[field]
    ]
    return sorted(diverged)


#: Fields of an issued document that its signed snapshot fixes for good. DDVS never edits an issued document
#: (a correction is a reissue, which creates a new document), so on a document signed over a snapshot each of
#: these must still equal the signed value. Two snapshot fields are deliberately not here:
#:   * academic_records: course grades live on the holder's profile and keep growing after the document is
#:     issued. Verifiers are shown the signed copy from the snapshot, so a later edit changes nothing they see.
#:   * institution_code: the platform may correct an institution's code. The institution is proven by its
#:     signing key, not by the code.
SIGNED_RECORD_FIELDS = (
    "holder_name",
    "document_type",
    "department",
    "issue_year",
    "grade_class",
    "evidence_type",
    "expires_at",
    "stamped_file_sha256",
    "file_sha256",
    "metadata_hash",
)


def _as_utc(value: Any) -> datetime | None:
    """A date-time from the database (naive, meaning UTC) or from a snapshot (ISO text) as an aware UTC value."""
    if value is None or value == "":
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    if not isinstance(value, datetime):
        raise ValueError(f"not a date-time: {value!r}")
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _signed_value(field: str, document: Any) -> Any:
    """The live value of one signed field, normalised exactly as freeze_credential_snapshot normalises it."""
    if field == "holder_name":
        return (document.holder_name or "").strip()
    if field == "document_type":
        return (document.document_type or "").strip().upper()
    if field == "department":
        return (document.department or "").strip()
    if field == "issue_year":
        return int(document.issue_year or 0)
    if field == "grade_class":
        return document.grade_class.strip() if document.grade_class else None
    if field == "evidence_type":
        return (document.evidence_type or "full_transcript").strip()
    if field == "expires_at":
        return _as_utc(getattr(document, "expires_at", None))
    if field in ("stamped_file_sha256", "file_sha256"):
        return getattr(document, field, None) or None
    if field == "metadata_hash":
        from app.services.evidence_metadata import metadata_canonical_hash

        return metadata_canonical_hash(getattr(document, "document_metadata", None) or {})
    raise KeyError(field)


def signed_record_mismatches(document: Any) -> list[str]:
    """Signed fields whose value on the database row no longer equals the signed snapshot.

    Only for documents signed over a snapshot (snapshot version 2 or later); older documents return an empty
    list and keep their original checks. Call it after the signature has been verified: the snapshot is then
    known to be exactly what the institution signed, and any difference means the row was changed outside
    DDVS. A value that cannot be read counts as changed, so a damaged row can never pass as genuine.
    """
    raw = getattr(document, "credential_snapshot", None)
    if not raw or (getattr(document, "snapshot_version", None) or 0) < 2:
        return []
    try:
        snap = json.loads(raw)
    except (ValueError, TypeError):
        return ["credential_snapshot"]
    if not isinstance(snap, dict):
        return ["credential_snapshot"]

    changed = []
    for field in SIGNED_RECORD_FIELDS:
        if field not in snap:
            continue  # not part of what this snapshot version signed
        try:
            live = _signed_value(field, document)
            signed = _as_utc(snap[field]) if field == "expires_at" else snap[field]
        except (ValueError, TypeError, AttributeError):
            changed.append(field)
            continue
        if live != signed:
            changed.append(field)
    return changed



def _get_key_password() -> bytes:
    from app.core.config import settings
    return settings.SIGNING_KEY_PASSWORD.encode()


def _ensure_keys() -> tuple[Ed25519PrivateKey, Ed25519PublicKey]:
    KEYS_DIR.mkdir(parents=True, exist_ok=True)
    password = _get_key_password()

    if not PRIVATE_KEY_PATH.exists():
        private_key = Ed25519PrivateKey.generate()
        PRIVATE_KEY_PATH.write_bytes(
            private_key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, BestAvailableEncryption(password))
        )
        PUBLIC_KEY_PATH.write_bytes(
            private_key.public_key().public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo)
        )

    private_key = load_pem_private_key(PRIVATE_KEY_PATH.read_bytes(), password=password)
    public_key  = load_pem_public_key(PUBLIC_KEY_PATH.read_bytes())
    return private_key, public_key


def sign_document(
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    institution_code: str,
) -> str:
    """Sign the canonical document record. Returns base64-encoded signature."""
    private_key, _ = _ensure_keys()
    signature = private_key.sign(
        _canonical_document_payload(
            public_document_id=public_document_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            institution_code=institution_code,
        )
    )
    return base64.b64encode(signature).decode()


def _canonical_document_payload(
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    institution_code: str,
    file_sha256: str | None = None,
    metadata_hash: str | None = None,
) -> bytes:
    payload = json.dumps({
        "id": public_document_id,
        "holder": holder_name.strip().lower(),
        "type": document_type.strip().upper(),
        "dept": department.strip().lower(),
        "year": issue_year,
        "inst": institution_code.strip().upper(),
        "file_hash": file_sha256 or "",
        "meta_hash": metadata_hash or "",
    }, sort_keys=True, separators=(",", ":"))
    return payload.encode()


def _get_institution_key_password(institution: Institution) -> bytes:
    """Derive a unique per-institution encryption key using PBKDF2 with institution.id as salt."""
    import hashlib

    from app.core.config import settings
    master = settings.SIGNING_KEY_PASSWORD.encode()
    salt = str(institution.id).encode()
    return hashlib.pbkdf2_hmac("sha256", master, salt, iterations=100_000)


def _load_institution_private_key(institution: Institution) -> Ed25519PrivateKey:
    """Load private key using KMS provider, falling back to legacy KEK formats."""
    kms = get_kms_provider()
    raw_payload = institution.signing_private_key_pem or ""
    try:
        pem_bytes = kms.decrypt_private_key(institution.id, raw_payload)
        return load_pem_private_key(pem_bytes, password=None)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        # Fallback for PBKDF2 PKCS8 encrypted legacy keys
        try:
            return load_pem_private_key(
                raw_payload.encode(),
                password=_get_institution_key_password(institution),
            )
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            return load_pem_private_key(
                raw_payload.encode(),
                password=_get_key_password(),
            )


def ensure_institution_signing_keys(db: Session, institution: Institution) -> None:
    if institution.signing_private_key_pem and institution.signing_public_key_pem:
        try:
            _load_institution_private_key(institution)
            return
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            logger.warning(
                "Institution %s (%s) has unusable signing private key; archiving public key and rotating fresh KMS key pair.",
                institution.id,
                institution.name,
            )
            if institution.signing_public_key_pem:
                retired = list(getattr(institution, "retired_public_keys", None) or [])
                if institution.signing_public_key_pem not in retired:
                    retired.append(institution.signing_public_key_pem)
                    institution.retired_public_keys = retired

    private_key = Ed25519PrivateKey.generate()
    pem_bytes = private_key.private_bytes(
        Encoding.PEM,
        PrivateFormat.PKCS8,
        NoEncryption(),
    )
    kms = get_kms_provider()
    institution.signing_private_key_pem = kms.encrypt_private_key(institution.id, pem_bytes)
    institution.signing_public_key_pem = private_key.public_key().public_bytes(
        Encoding.PEM,
        PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    institution.signing_key_created_at = datetime.now(timezone.utc)
    # T08 — Explicitly mark the key as active when created.
    institution.signing_key_state = "active"
    institution.signing_key_retired_at = None
    db.add(institution)


def sign_document_for_institution(
    db: Session,
    institution: Institution,
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    file_sha256: str | None = None,
    metadata_hash: str | None = None,
    credential_snapshot: str | None = None,
) -> str:
    """Sign a document with the institution's active signing key.

    T08: Raises ValueError when the institution's current key is revoked so
    that no new credentials can be issued against a compromised key.
    """
    ensure_institution_signing_keys(db, institution)

    key_state = getattr(institution, "signing_key_state", None) or "active"
    if key_state == "revoked":
        raise ValueError(
            f"Institution '{institution.code}' signing key is revoked. "
            "Rotate the key before issuing new documents."
        )

    private_key = _load_institution_private_key(institution)
    
    if credential_snapshot:
        payload = credential_snapshot.encode()
    else:
        payload = _canonical_document_payload(
            public_document_id=public_document_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            institution_code=institution.code,
            file_sha256=file_sha256,
            metadata_hash=metadata_hash,
        )
    
    signature = private_key.sign(payload)
    return base64.b64encode(signature).decode()


def verify_signature_for_institution(
    institution: Institution,
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    signature_b64: str,
    file_sha256: str | None = None,
    metadata_hash: str | None = None,
    credential_snapshot: str | None = None,
    snapshot_version: int | None = None,
) -> bool:
    """Strictly verify a document signature against the exact canonical payload.

    T08: Verification is allowed against both active AND retired keys so that
    legacy documents signed under a previous key still verify. Revoked keys are
    also checked — their historical signatures are still technically verifiable
    (the math is correct) but the caller should surface a warning that the key
    was compromised.

    SECURITY (T01): Hash-stripping fallback has been removed. The signature is
    verified only against the precise payload built from the supplied file_sha256
    and metadata_hash arguments.
    """
    if not institution.signing_public_key_pem and not getattr(institution, "retired_public_keys", []):
        return False
        
    keys_to_try = []
    if institution.signing_public_key_pem:
        keys_to_try.append(institution.signing_public_key_pem)
    
    if getattr(institution, "retired_public_keys", None):
        keys_to_try.extend(institution.retired_public_keys)
        
    if snapshot_version and snapshot_version >= 2 and credential_snapshot:
        payload = credential_snapshot.encode()
    else:
        payload = _canonical_document_payload(
            public_document_id=public_document_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            institution_code=institution.code,
            file_sha256=file_sha256,
            metadata_hash=metadata_hash,
        )

    try:
        signature = base64.b64decode(signature_b64)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        return False

    for pem in keys_to_try:
        try:
            public_key = load_pem_public_key(pem.encode())
            public_key.verify(signature, payload)
            return True
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            continue
            
    return False


def rotate_institution_signing_key(db: Session, institution: Institution) -> str:
    """T08 — Rotate the institution's signing key.

    Retires the current key (preserving its public key for legacy verification)
    and generates a new active key pair.

    Returns the new public key in PEM format.

    The old private key is overwritten after retirement so it can no longer sign
    new documents.  Historical documents continue to verify because the
    verification path uses the public key recorded at document issuance time —
    however, because we only store the *current* public key on the Institution
    model, callers responsible for verifying historical documents must keep an
    external record of rotated public keys if needed.

    Note: if you need to store historical public keys, extend the Institution
    model with a JSON column ``retired_public_keys`` as a list of PEM strings.
    """
    now = datetime.now(timezone.utc)

    old_state = getattr(institution, "signing_key_state", None) or "active"
    if old_state != "revoked":
        institution.signing_key_state = "retired"
        institution.signing_key_retired_at = now
        
    # Append the retiring public key to retired_public_keys for legacy verification.
    if institution.signing_public_key_pem:
        retired = list(getattr(institution, "retired_public_keys", None) or [])
        if institution.signing_public_key_pem not in retired:
            retired.append(institution.signing_public_key_pem)
            institution.retired_public_keys = retired

    # Generate and persist the new key pair using KMS provider.
    new_private_key = Ed25519PrivateKey.generate()
    new_pem_bytes = new_private_key.private_bytes(
        Encoding.PEM,
        PrivateFormat.PKCS8,
        NoEncryption(),
    )
    kms = get_kms_provider()
    institution.signing_private_key_pem = kms.encrypt_private_key(institution.id, new_pem_bytes)
    new_public_pem = new_private_key.public_key().public_bytes(
        Encoding.PEM,
        PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    institution.signing_public_key_pem = new_public_pem
    institution.signing_key_created_at = now
    institution.signing_key_state = "active"
    institution.signing_key_retired_at = None
    db.add(institution)
    return new_public_pem


def revoke_institution_signing_key(db: Session, institution: Institution, reason: str = "") -> None:
    """
    Explicitly revoke an institution's current signing key due to compromise, breach, or policy violation.
    Prevents new credential issuance and marks key state as revoked with timestamp.
    """
    ensure_institution_signing_keys(db, institution)
    institution.signing_key_state = "revoked"
    institution.signing_key_retired_at = datetime.now(timezone.utc)
    db.add(institution)



def verify_signature(
    public_document_id: str,
    holder_name: str,
    document_type: str,
    department: str,
    issue_year: int,
    institution_code: str,
    signature_b64: str,
) -> bool:
    """Verify a document signature. Returns True if valid, False if tampered."""
    try:
        _, public_key = _ensure_keys()
        signature = base64.b64decode(signature_b64)
        public_key.verify(
            signature,
            _canonical_document_payload(
                public_document_id=public_document_id,
                holder_name=holder_name,
                document_type=document_type,
                department=department,
                issue_year=issue_year,
                institution_code=institution_code,
            ),
        )
        return True
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        return False


def get_public_key_pem() -> str:
    """Return the public key in PEM format for transparency."""
    _, public_key = _ensure_keys()
    return public_key.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo).decode()
