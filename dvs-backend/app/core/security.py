from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import settings

# A05 — Migrate to argon2 to avoid bcrypt's silent 72-byte truncation.
# bcrypt is retained as a deprecated fallback so existing users can still log in.
pwd_context = CryptContext(schemes=["argon2", "bcrypt"], deprecated="auto")
ALGORITHM = "HS256"


def decode_session_token(token: str, expected_type: str) -> dict[str, Any]:
    """Validate the lifetime and category shared by every session entry point.

    R02: python-jose can raise TypeError or OverflowError for null, list, infinite
    or oversized numeric exp/iat values instead of JWTError. We normalise all such
    failures to JWTError so invalid credentials always return 401, never 500.
    """
    import math

    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[ALGORITHM],
            options={"require_exp": True, "require_iat": True, "require_sub": True},
        )
    except JWTError:
        raise
    except (TypeError, OverflowError, ValueError) as exc:
        raise JWTError("Invalid token encoding") from exc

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
    import time
    import logging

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
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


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
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)
