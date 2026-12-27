import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from uuid import uuid4

try:
    import redis
except ImportError:  # pragma: no cover - exercised only when dependency is absent
    redis = None

from app.core.config import settings
from app.services.email_service import send_admin_security_alert
from app.services.rate_limit import InMemoryRateLimiter


class RedisRateLimiter:
    def __init__(self, max_requests: int = 45, window_seconds: int = 60) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._fallback = InMemoryRateLimiter(max_requests=max_requests, window_seconds=window_seconds)
        self._blocked: dict[str, list[datetime]] = defaultdict(list)
        self._alert_window = timedelta(minutes=5)
        self._lock = threading.Lock()
        self._client = None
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
                import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
                self._client = None

    def allow_request(self, key: str) -> bool:
        if not self._client:
            return self._fallback.allow_request(key)

        try:
            now_ns = time.time_ns()
            now = now_ns / 1_000_000_000
            cutoff = now - self._window_seconds
            redis_key = f"dvs:rate_limit:{key}"
            member = f"{now_ns}:{uuid4().hex}"  # unique: requests in the same clock tick must each count

            pipe = self._client.pipeline()
            pipe.zremrangebyscore(redis_key, 0, cutoff)
            pipe.zcard(redis_key)
            _, count = pipe.execute()

            if int(count) >= self._max_requests:
                self._client.expire(redis_key, self._window_seconds)
                self._record_block(key)
                return False

            pipe = self._client.pipeline()
            pipe.zadd(redis_key, {member: now})
            pipe.expire(redis_key, self._window_seconds)
            pipe.execute()
            return True
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            return self._fallback.allow_request(key)

    def _record_block(self, key: str) -> None:
        now = datetime.now(timezone.utc)
        should_alert = False
        with self._lock:
            cutoff = now - self._alert_window
            blocked = self._blocked[key]
            while blocked and blocked[0] < cutoff:
                blocked.pop(0)
            blocked.append(now)
            should_alert = len(blocked) == 3
        if should_alert:
            threading.Thread(
                target=send_admin_security_alert,
                kwargs={
                    "subject": f"DDVS Security Alert: Verification rate limit repeated - {key}",
                    "body": (
                        "<p>A public verification requester was rate limited repeatedly.</p>"
                        f"<ul><li><strong>Requester IP:</strong> {key}</li>"
                        f"<li><strong>Time:</strong> {now.isoformat()}</li></ul>"
                    ),
                },
                daemon=True,
            ).start()
