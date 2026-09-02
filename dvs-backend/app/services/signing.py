"""
Digital signature service using Ed25519.
- On first startup, generates a key pair and saves to storage/keys/
- Private key is encrypted with SIGNING_KEY_PASSWORD from config
- Signs document records when created
- Verifies signatures during verification
"""
import base64
import json
from pathlib import Path
from datetime import datetime, timezone

from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)
from cryptography.hazmat.primitives.serialization import (
    BestAvailableEncryption,
    Encoding,
    PrivateFormat,
    PublicFormat,
    load_pem_private_key,
    load_pem_public_key,
)
from sqlalchemy.orm import Session

from app.models.institution import Institution

KEYS_DIR = Path("./storage/keys")
PRIVATE_KEY_PATH = KEYS_DIR / "dvs_private.pem"
PUBLIC_KEY_PATH  = KEYS_DIR / "dvs_public.pem"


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
    """Load private key using per-institution derived key, falling back to master key for legacy records."""
    try:
        return load_pem_private_key(
            institution.signing_private_key_pem.encode(),
            password=_get_institution_key_password(institution),
        )
    except Exception:
        return load_pem_private_key(
            institution.signing_private_key_pem.encode(),
            password=_get_key_password(),
        )


def ensure_institution_signing_keys(db: Session, institution: Institution) -> None:
    if institution.signing_private_key_pem and institution.signing_public_key_pem:
        return

    private_key = Ed25519PrivateKey.generate()
    password = _get_institution_key_password(institution)
    institution.signing_private_key_pem = private_key.private_bytes(
        Encoding.PEM,
        PrivateFormat.PKCS8,
        BestAvailableEncryption(password),
    ).decode()
    institution.signing_public_key_pem = private_key.public_key().public_bytes(
        Encoding.PEM,
        PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    institution.signing_key_created_at = datetime.now(timezone.utc)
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
) -> str:
    ensure_institution_signing_keys(db, institution)
    private_key = _load_institution_private_key(institution)
    signature = private_key.sign(
        _canonical_document_payload(
            public_document_id=public_document_id,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            institution_code=institution.code,
            file_sha256=file_sha256,
            metadata_hash=metadata_hash,
        )
    )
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
) -> bool:
    if not institution.signing_public_key_pem:
        return False
    try:
        public_key = load_pem_public_key(institution.signing_public_key_pem.encode())
        signature = base64.b64decode(signature_b64)
        public_key.verify(
            signature,
            _canonical_document_payload(
                public_document_id=public_document_id,
                holder_name=holder_name,
                document_type=document_type,
                department=department,
                issue_year=issue_year,
                institution_code=institution.code,
                file_sha256=file_sha256,
                metadata_hash=metadata_hash,
            ),
        )
        return True
    except Exception:
        # Backward compatibility: try without metadata_hash, then without file_hash
        for fh, mh in [(file_sha256, None), (None, None)]:
            try:
                public_key.verify(
                    signature,
                    _canonical_document_payload(
                        public_document_id=public_document_id,
                        holder_name=holder_name,
                        document_type=document_type,
                        department=department,
                        issue_year=issue_year,
                        institution_code=institution.code,
                        file_sha256=fh,
                        metadata_hash=mh,
                    ),
                )
                return True
            except Exception:
                continue
        return False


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
    except Exception:
        return False


def get_public_key_pem() -> str:
    """Return the public key in PEM format for transparency."""
    _, public_key = _ensure_keys()
    return public_key.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo).decode()
