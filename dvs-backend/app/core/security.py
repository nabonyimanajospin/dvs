from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from jose import jwt
from passlib.context import CryptContext

from app.core.config import settings

pwd_context = CryptContext(schemes=["bcrypt"], bcrypt__rounds=12, deprecated="auto")
ALGORITHM = "HS256"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    import time
    import logging

    logger = logging.getLogger(__name__)
    start = time.monotonic()
    try:
        ok = pwd_context.verify(plain_password[:72], hashed_password)
        return ok
    finally:
        dur_ms = (time.monotonic() - start) * 1000
        # Only log slow password verifications to avoid noise and never log secrets
        if dur_ms > 500:
            logger.debug("security.verify_password: slow bcrypt verify %.1fms", dur_ms)


def hash_password(password: str) -> str:
    # keep hashing behavior unchanged
    return pwd_context.hash(password[:72])


def create_access_token(subject: str, expires_minutes: int | None = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": "access",
        "iat": now.timestamp(),
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)


def create_refresh_token(subject: str, jti: str | None = None) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    payload: dict[str, Any] = {
        "sub": subject,
        "type": "refresh",
        "iat": now.timestamp(),
        "exp": expire,
        "jti": jti or str(uuid4()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=ALGORITHM)
