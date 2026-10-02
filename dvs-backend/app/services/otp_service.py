import secrets
import hmac
import hashlib
import time
import threading
from datetime import datetime, timezone, timedelta
from typing import Optional

try:
    import redis
except ImportError:  # pragma: no cover - exercised only if dependency is absent
    redis = None

from app.core.config import settings

_otp_store: dict[str, tuple[str, datetime]] = {}
_proof_token_store: dict[str, tuple[str, datetime]] = {}
_otp_store_lock = threading.Lock()

# Module-level Redis connection pool — created once, reused on every call.
# This avoids opening a new TCP connection on every OTP operation.
_redis_pool: Optional["redis.ConnectionPool"] = None
_redis_pool_lock = threading.Lock()


def _redis_client() -> Optional["redis.Redis"]:
    global _redis_pool
    if not settings.REDIS_URL or redis is None:
        return None
    try:
        with _redis_pool_lock:
            if _redis_pool is None:
                _redis_pool = redis.ConnectionPool.from_url(
                    settings.REDIS_URL,
                    decode_responses=True,
                    socket_connect_timeout=0.2,
                    socket_timeout=0.2,
                )
        client = redis.Redis(connection_pool=_redis_pool)
        client.ping()
        return client
    except Exception as exc:
        if settings.ENV.lower() == "production":
            from fastapi import HTTPException
            raise HTTPException(status_code=503, detail="Verification codes are temporarily unavailable") from exc
        return None


def _cache_key(public_document_id: str) -> str:
    return f"dvs:otp:{public_document_id}"


def _proof_token_cache_key(public_document_id: str) -> str:
    return f"dvs:proof-token:{public_document_id}"


def generate_otp_code() -> str:
    """Generate a cryptographically secure numeric OTP code."""
    return "".join(str(secrets.randbelow(10)) for _ in range(settings.OTP_CODE_LENGTH))


def store_otp_code(public_document_id: str, code: str) -> None:
    client = _redis_client()
    cache_key = _cache_key(public_document_id)
    if client is not None:
        client.set(cache_key, code, ex=settings.OTP_CODE_TTL_SECONDS)
        return

    expires_at = datetime.now(timezone.utc) + timedelta(seconds=settings.OTP_CODE_TTL_SECONDS)
    with _otp_store_lock:
        _otp_store[cache_key] = (code, expires_at)


def get_otp_code(public_document_id: str) -> Optional[str]:
    client = _redis_client()
    cache_key = _cache_key(public_document_id)
    if client is not None:
        return client.get(cache_key)

    with _otp_store_lock:
        entry = _otp_store.get(cache_key)
        if not entry:
            return None
        code, expires_at = entry
        if datetime.now(timezone.utc) >= expires_at:
            del _otp_store[cache_key]
            return None
        return code


def delete_otp_code(public_document_id: str) -> None:
    client = _redis_client()
    cache_key = _cache_key(public_document_id)
    if client is not None:
        client.delete(cache_key)
        return

    with _otp_store_lock:
        _otp_store.pop(cache_key, None)


def validate_otp_code(public_document_id: str, code: str) -> bool:
    client = _redis_client()
    key = _cache_key(public_document_id)
    candidate = code.strip()
    if client is not None:
        # Comparison and deletion must be one operation across all API workers.
        return bool(client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then "
            "return redis.call('DEL', KEYS[1]) else return 0 end",
            1, key, candidate,
        ))
    with _otp_store_lock:
        entry = _otp_store.get(key)
        if not entry:
            return False
        stored, expires_at = entry
        if datetime.now(timezone.utc) >= expires_at:
            _otp_store.pop(key, None)
            return False
        if not hmac.compare_digest(stored.encode(), candidate.encode()):
            return False
        del _otp_store[key]
        return True


def issue_proof_access_token(public_document_id: str) -> str:
    # HMAC-signed stateless token
    # payload: public_document_id | expiration_timestamp | salt
    exp = int(time.time() + settings.OTP_CODE_TTL_SECONDS)
    salt = secrets.token_hex(8)
    msg = f"{public_document_id}|{exp}|{salt}"
    sig = hmac.new(
        settings.SECRET_KEY.encode(),
        msg.encode(),
        hashlib.sha256
    ).hexdigest()
    return f"{msg}.{sig}"


def validate_proof_access_token(public_document_id: str, token: str | None) -> bool:
    if not token:
        return False
    try:
        parts = token.strip().split(".")
        if len(parts) != 2:
            return False
        msg, sig = parts
        
        expected_sig = hmac.new(
            settings.SECRET_KEY.encode(),
            msg.encode(),
            hashlib.sha256
        ).hexdigest()
        
        if not hmac.compare_digest(sig, expected_sig):
            return False
            
        msg_parts = msg.split("|")
        if len(msg_parts) != 3:
            return False
        doc_id, exp_str, salt = msg_parts
        
        if doc_id != public_document_id:
            return False
            
        exp = int(exp_str)
        if time.time() > exp:
            return False
            
        return True
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        return False
