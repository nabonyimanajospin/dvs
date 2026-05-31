import time

try:
    import redis
except ImportError:  # pragma: no cover - exercised only when dependency is absent
    redis = None

from app.core.config import settings
from app.services.rate_limit import InMemoryRateLimiter


class RedisRateLimiter:
    def __init__(self, max_requests: int = 45, window_seconds: int = 60) -> None:
        self._max_requests = max_requests
        self._window_seconds = window_seconds
        self._fallback = InMemoryRateLimiter(max_requests=max_requests, window_seconds=window_seconds)
        self._client = None
        if settings.REDIS_URL and redis:
            try:
                self._client = redis.Redis.from_url(
                    settings.REDIS_URL,
                    decode_responses=True,
                    socket_connect_timeout=0.2,
                    socket_timeout=0.2,
                )
                self._client.ping()
            except Exception:
                self._client = None

    def allow_request(self, key: str) -> bool:
        if not self._client:
            return self._fallback.allow_request(key)

        try:
            now_ns = time.time_ns()
            now = now_ns / 1_000_000_000
            cutoff = now - self._window_seconds
            redis_key = f"dvs:rate_limit:{key}"
            member = str(now_ns)

            pipe = self._client.pipeline()
            pipe.zremrangebyscore(redis_key, 0, cutoff)
            pipe.zcard(redis_key)
            _, count = pipe.execute()

            if int(count) >= self._max_requests:
                self._client.expire(redis_key, self._window_seconds)
                return False

            pipe = self._client.pipeline()
            pipe.zadd(redis_key, {member: now})
            pipe.expire(redis_key, self._window_seconds)
            pipe.execute()
            return True
        except Exception:
            return self._fallback.allow_request(key)
