import threading
from datetime import datetime, timezone

try:
    import redis
except ImportError:  # pragma: no cover - exercised only when dependency is absent
    redis = None

from app.core.config import settings
from app.services.email_service import send_admin_security_alert
from app.services.login_limiter import LoginRateLimiter


class RedisLoginRateLimiter:
    def __init__(self, max_attempts: int = 5, block_minutes: int = 10) -> None:
        self._max_attempts = max_attempts
        self._block_seconds = block_minutes * 60
        self._fallback = LoginRateLimiter(max_attempts=max_attempts, block_minutes=block_minutes)
        self._client = None
        # R08: Prefer REDIS_SECURITY_STATE_URL (noeviction policy required) so that
        # login abuse controls are never silently evicted under memory pressure.
        # Fall back to REDIS_URL only if the dedicated security store is not configured.
        redis_url = settings.REDIS_SECURITY_STATE_URL or settings.REDIS_URL
        if redis_url and redis:
            try:
                self._client = redis.Redis.from_url(
                    redis_url,
                    decode_responses=True,
                    socket_connect_timeout=0.2,
                    socket_timeout=0.2,
                )
                self._client.ping()
            except Exception as e:
                import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
                self._client = None


    def is_blocked(self, key: str) -> bool:
        if not self._client:
            return self._fallback.is_blocked(key)

        try:
            return bool(self._client.exists(self._block_key(key)))
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            return self._fallback.is_blocked(key)

    def record_failure(self, key: str) -> None:
        if not self._client:
            self._fallback.record_failure(key)
            return

        try:
            attempts_key = self._attempts_key(key)
            attempts = int(self._client.incr(attempts_key))
            self._client.expire(attempts_key, self._block_seconds)
            if attempts >= self._max_attempts:
                self._client.setex(self._block_key(key), self._block_seconds, "1")
                self._client.delete(attempts_key)
                now = datetime.now(timezone.utc)
                threading.Thread(
                    target=send_admin_security_alert,
                    kwargs={
                        "subject": f"DVS Security Alert: Login brute force blocked - {key}",
                        "body": (
                            "<p>A login brute force attempt was detected and blocked.</p>"
                            f"<ul><li><strong>Key (IP:email):</strong> {key}</li>"
                            f"<li><strong>Time:</strong> {now.isoformat()}</li></ul>"
                        ),
                    },
                    daemon=True,
                ).start()
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            self._fallback.record_failure(key)

    def record_success(self, key: str) -> None:
        if not self._client:
            self._fallback.record_success(key)
            return

        try:
            self._client.delete(self._attempts_key(key), self._block_key(key))
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            self._fallback.record_success(key)

    @staticmethod
    def _attempts_key(key: str) -> str:
        return f"dvs:login:attempts:{key}"

    @staticmethod
    def _block_key(key: str) -> str:
        return f"dvs:login:blocked:{key}"
