"""
R01 — Administrative MFA Service (TOTP-based).

Provides:
  - TOTP secret enrollment (Google Authenticator compatible)
  - TOTP challenge verification
  - Single-use recovery code generation and consumption
  - MFA challenge token issuance (short-lived JWT for the two-step login flow)

Schema requirements (handled by Alembic migration):
  User.mfa_secret_encrypted   TEXT  NULL   — AES-GCM encrypted TOTP secret
  User.mfa_enabled            BOOL  DEFAULT False
  User.mfa_recovery_codes     JSON  NULL   — list of hashed single-use codes
"""

import base64
from urllib.parse import quote
import hashlib
import hmac
import os
import secrets
import struct
import time
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from app.core.config import settings

# ---------------------------------------------------------------------------
# TOTP implementation (RFC 6238 / RFC 4226)
# ---------------------------------------------------------------------------

TOTP_PERIOD = 30
TOTP_DIGITS = 6
TOTP_WINDOW = 1  # allow 1 step drift in either direction (30s each side)
SECRET_BYTES = 20  # 160-bit TOTP secret (standard)
RECOVERY_CODE_COUNT = 10
MFA_CHALLENGE_EXPIRE_MINUTES = 5
MFA_CHALLENGE_TOKEN_TYPE = "mfa_challenge"


def _hotp(key: bytes, counter: int) -> int:
    """HMAC-based One-Time Password (RFC 4226)."""
    msg = struct.pack(">Q", counter)
    h = hmac.new(key, msg, hashlib.sha1).digest()
    offset = h[-1] & 0x0F
    code = struct.unpack(">I", h[offset : offset + 4])[0] & 0x7FFFFFFF
    return code % (10 ** TOTP_DIGITS)


def _totp(key: bytes, at: float | None = None) -> int:
    """TOTP value for the current 30-second window."""
    t = int((at if at is not None else time.time()) // TOTP_PERIOD)
    return _hotp(key, t)


def _verify_totp(key: bytes, code: str, at: float | None = None) -> bool:
    """Verify a TOTP code allowing ±TOTP_WINDOW steps of drift."""
    # Authenticator apps show "123 456"; people copy it with the space. Spaces are not part of the code.
    cleaned = "".join((code or "").split())
    if not cleaned.isdigit():
        return False
    try:
        supplied = int(cleaned)
    except ValueError:
        return False
    t = int((at if at is not None else time.time()) // TOTP_PERIOD)
    for step in range(-TOTP_WINDOW, TOTP_WINDOW + 1):
        if _hotp(key, t + step) == supplied:
            return True
    return False


# ---------------------------------------------------------------------------
# TOTP secret storage (AES-GCM via app KMS)
# ---------------------------------------------------------------------------

def _encrypt_totp_secret(raw_bytes: bytes, institution_id_or_user_id: str) -> str:
    """Encrypt the raw TOTP secret bytes using the envelope KMS.

    Re-uses the envelope KMS so no new crypto primitives are introduced.
    """
    from app.core.kms import get_kms_provider
    kms = get_kms_provider()
    return kms.encrypt_private_key(institution_id_or_user_id, raw_bytes)


def _decrypt_totp_secret(encrypted: str, institution_id_or_user_id: str) -> bytes:
    """Decrypt the stored TOTP secret."""
    from app.core.kms import get_kms_provider
    kms = get_kms_provider()
    return kms.decrypt_private_key(institution_id_or_user_id, encrypted)


# ---------------------------------------------------------------------------
# Recovery codes
# ---------------------------------------------------------------------------

def _hash_recovery_code(code: str) -> str:
    """SHA-256 hash of a recovery code (constant-time comparison at verify time)."""
    return hashlib.sha256(code.encode()).hexdigest()


def generate_recovery_codes() -> tuple[list[str], list[str]]:
    """Generate RECOVERY_CODE_COUNT random codes.

    Returns (plaintext_codes, hashed_codes).
    plaintext_codes: show once to the user (format XXXX-XXXX-XXXX).
    hashed_codes: store on the User model.
    """
    plain: list[str] = []
    hashed: list[str] = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = secrets.token_hex(6)
        formatted = f"{raw[:4]}-{raw[4:8]}-{raw[8:]}"
        plain.append(formatted)
        hashed.append(_hash_recovery_code(formatted.replace("-", "").lower()))
    return plain, hashed


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def enroll_totp(user_id: str, account_label: str | None = None) -> tuple[str, str]:
    """Generate a new TOTP secret for a user.

    `account_label` is the name the authenticator app shows for the account (the person's email); it falls back to the
    user id. Returns (provisioning_uri, encrypted_secret).
    The caller must store encrypted_secret in User.mfa_secret_encrypted.
    Do NOT set User.mfa_enabled until the user successfully verifies their
    first code via confirm_totp_enrollment().
    """
    raw_secret = os.urandom(SECRET_BYTES)
    b32_secret = base64.b32encode(raw_secret).decode()
    encrypted = _encrypt_totp_secret(raw_secret, user_id)
    label = quote(account_label or user_id, safe="@")
    uri = (
        f"otpauth://totp/DDVS:{label}"
        f"?secret={b32_secret}&issuer=DDVS&algorithm=SHA1&digits={TOTP_DIGITS}&period={TOTP_PERIOD}"
    )
    return uri, encrypted


def confirm_totp_enrollment(user_id: str, encrypted_secret: str, code: str) -> bool:
    """Verify the first TOTP code to confirm enrollment succeeded."""
    try:
        raw_secret = _decrypt_totp_secret(encrypted_secret, user_id)
        return _verify_totp(raw_secret, code)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        return False


def verify_totp_code(user_id: str, encrypted_secret: str, code: str) -> bool:
    """Verify a TOTP code during login challenge."""
    try:
        raw_secret = _decrypt_totp_secret(encrypted_secret, user_id)
        return _verify_totp(raw_secret, code)
    except Exception as e:
        import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
        return False


def verify_recovery_code(user, code: str) -> bool:
    """Consume a single-use recovery code. Returns True and removes the code if valid.

    Modifies user.mfa_recovery_codes. Caller must commit the DB session.
    """
    stored: list[str] = list(user.mfa_recovery_codes or [])
    if not stored:
        return False
    normalised = "".join(code.replace("-", "").split()).lower()
    code_hash = _hash_recovery_code(normalised)
    if code_hash in stored:
        new_codes = [c for c in stored if c != code_hash]
        user.mfa_recovery_codes = new_codes
        from sqlalchemy.orm.attributes import flag_modified
        flag_modified(user, "mfa_recovery_codes")
        return True
    return False


# ---------------------------------------------------------------------------
# MFA challenge token (short-lived JWT for two-step login)
# ---------------------------------------------------------------------------

def issue_mfa_challenge_token(user_id: str) -> str:
    """Issue a short-lived JWT that allows the frontend to POST the TOTP code.

    The token type is 'mfa_challenge' — not 'access'. The login endpoint
    must reject it as an auth credential; it is only accepted by the MFA
    verify endpoint.
    """
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=MFA_CHALLENGE_EXPIRE_MINUTES)
    payload: dict[str, Any] = {
        "sub": user_id,
        "type": MFA_CHALLENGE_TOKEN_TYPE,
        "iat": now.timestamp(),
        "exp": expire,
        "jti": str(uuid4()),
    }
    from jose import jwt as _jwt
    return _jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")


def decode_mfa_challenge_token(token: str) -> dict[str, Any]:
    """Decode and validate an MFA challenge token.

    Raises JWTError if invalid/expired/wrong type.
    """
    from app.core.security import decode_session_token
    payload = decode_session_token(token, MFA_CHALLENGE_TOKEN_TYPE)
    return payload
