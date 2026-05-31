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
    payload = json.dumps({
        "id": public_document_id,
        "holder": holder_name.strip().lower(),
        "type": document_type.strip().upper(),
        "dept": department.strip().lower(),
        "year": issue_year,
        "inst": institution_code.strip().upper(),
    }, sort_keys=True, separators=(",", ":"))
    signature = private_key.sign(payload.encode())
    return base64.b64encode(signature).decode()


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
        payload = json.dumps({
            "id": public_document_id,
            "holder": holder_name.strip().lower(),
            "type": document_type.strip().upper(),
            "dept": department.strip().lower(),
            "year": issue_year,
            "inst": institution_code.strip().upper(),
        }, sort_keys=True, separators=(",", ":"))
        signature = base64.b64decode(signature_b64)
        public_key.verify(signature, payload.encode())
        return True
    except Exception:
        return False


def get_public_key_pem() -> str:
    """Return the public key in PEM format for transparency."""
    _, public_key = _ensure_keys()
    return public_key.public_bytes(Encoding.PEM, PublicFormat.SubjectPublicKeyInfo).decode()
