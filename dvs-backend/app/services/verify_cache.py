"""
Verification result cache — Redis-backed, short TTL.

Kept in its own module to avoid circular imports between
document_service (which writes) and verification_service (which reads/writes).

TTL is aligned with public Cache-Control (s-maxage≈30): fast repeated lookups
without holding large blobs (result JSON only).
"""
import json
import logging

logger = logging.getLogger(__name__)

_VERIFY_CACHE_TTL_SECONDS = 45
_UNCACHEABLE_OUTCOMES = {"TAMPERED", "RATE_LIMITED"}


def _verify_cache_key(public_document_id: str) -> str:
    return f"dvs:verify-result:{public_document_id}"


def _redis_client():
    """Reuse the connection pool already set up in otp_service."""
    try:
        from app.services.otp_service import _redis_client as _otp_redis_client
        return _otp_redis_client()
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        return None


def get_cached_verification(public_document_id: str) -> dict | None:
    """Return a cached verification result, or None if absent/unavailable."""
    try:
        client = _redis_client()
        if client is None:
            return None
        raw = client.get(_verify_cache_key(public_document_id))
        if raw:
            return json.loads(raw)
    except Exception as exc:
        logger.debug("verify_cache.get error: %s", exc)
    return None


def set_cached_verification(public_document_id: str, result: dict) -> None:
    """Cache result for TTL seconds. TAMPERED outcomes are never cached."""
    if result.get("status") in _UNCACHEABLE_OUTCOMES:
        return
    try:
        client = _redis_client()
        if client is None:
            return
        client.set(
            _verify_cache_key(public_document_id),
            json.dumps(result, default=str),
            ex=_VERIFY_CACHE_TTL_SECONDS,
        )
    except Exception as exc:
        logger.debug("verify_cache.set error: %s", exc)


def invalidate_verify_cache(public_document_id: str) -> None:
    """Delete cache entry when document status changes (approve/revoke/dispute/resolve)."""
    try:
        client = _redis_client()
        if client:
            client.delete(_verify_cache_key(public_document_id))
    except Exception as exc:
        logger.debug("verify_cache.invalidate error: %s", exc)
