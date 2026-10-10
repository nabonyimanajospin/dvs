from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from jose import JWTError, jwt
from jose.exceptions import JWKError
from passlib.context import CryptContext

from app.core.config import settings

# A05 — Migrate to argon2 to avoid bcrypt's silent 72-byte truncation.
# bcrypt is retained as a deprecated fallback so existing users can still log in.
pwd_context = CryptContext(schemes=["argon2", "bcrypt"], deprecated="auto")
ALGORITHM = "HS256"


def _get_signing_key_and_alg() -> tuple[str, str, str]:
    """Return (encode_key, decode_key, algorithm).

    Exactly one algorithm is in force at a time. RS256 when both JWT_PRIVATE_KEY and
    JWT_PUBLIC_KEY are set, otherwise HS256 with SECRET_KEY. Production refuses to
    start with only one of the two RS256 keys (see config._enforce_production_requirements).
    """
    if settings.JWT_PRIVATE_KEY and settings.JWT_PUBLIC_KEY:
        return settings.JWT_PRIVATE_KEY, settings.JWT_PUBLIC_KEY, "RS256"
    return settings.SECRET_KEY, settings.SECRET_KEY, "HS256"


def decode_session_token(token: str, expected_type: str) -> dict[str, Any]:
    """Validate the lifetime and category shared by every session entry point.

    R02: python-jose can raise TypeError or OverflowError for null, list, infinite
    or oversized numeric exp/iat values instead of JWTError. We normalise all such
    failures to JWTError so invalid credentials always return 401, never 500.

    Only the configured algorithm is accepted. Accepting a list would let an attacker
    pick the algorithm, and an HS256 fallback would let SECRET_KEY mint sessions even
    after RS256 is enabled. Switching modes therefore ends existing sessions once.
    """
    import math

    _, decode_key, algorithm = _get_signing_key_and_alg()

    try:
        payload = jwt.decode(
            token, decode_key, algorithms=[algorithm],
            options={"require_exp": True, "require_iat": True, "require_sub": True},
        )
    except (TypeError, OverflowError, ValueError) as exc:
        raise JWTError("Invalid token encoding") from exc
    except JWKError as exc:
        # Token algorithm does not fit the configured key: treat as an invalid credential.
        raise JWTError("Invalid token") from exc

    if payload.get("type") != expected_type or not isinstance(payload.get("sub"), str) or not payload["sub"]:
        raise JWTError("Invalid session claims")
    for name in ("iat", "exp"):
        value = payload[name]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
            raise JWTError("Invalid session timestamp")
    if payload["iat"] > datetime.now(timezone.utc).timestamp() + 30 or payload["exp"] <= payload["iat"]:
        raise JWTError("Invalid session lifetime")
    return payload


def verify_password(plain_password: str, hashed_password: str) -> bool:
    import logging
    import time

    logger = logging.getLogger(__name__)
    start = time.monotonic()
    try:
        # Legacy bcrypt hashes in passlib start with $2
        if hashed_password.startswith("$2"):
            ok = pwd_context.verify(plain_password[:72], hashed_password)
        else:
            ok = pwd_context.verify(plain_password, hashed_password)
        return ok
    finally:
        dur_ms = (time.monotonic() - start) * 1000
        # Only log slow password verifications to avoid noise and never log secrets
        if dur_ms > 500:
            logger.debug("security.verify_password: slow verify %.1fms", dur_ms)


def hash_password(password: str) -> str:
    # A05 — New hashes use argon2 (no truncation needed)
    return pwd_context.hash(password)


def create_access_token(subject: str, expires_minutes: int | None = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": "access",
        "iat": now.timestamp(),
        "exp": expire,
        "jti": str(uuid4()),
    }
    encode_key, _, alg = _get_signing_key_and_alg()
    return jwt.encode(payload, encode_key, algorithm=alg)


def create_refresh_token(subject: str, jti: str | None = None, fingerprint: str | None = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": "refresh",
        "iat": now.timestamp(),
        "exp": expire,
        "jti": jti or str(uuid4()),
    }
    if fingerprint:
        payload["fp"] = fingerprint
    encode_key, _, alg = _get_signing_key_and_alg()
    return jwt.encode(payload, encode_key, algorithm=alg)
