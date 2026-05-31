from collections import defaultdict
from datetime import datetime, timedelta, timezone


class InMemoryRateLimiter:
    def __init__(self, max_requests: int = 45, window_seconds: int = 60) -> None:
        self._bucket = defaultdict(list)
        self._max_requests = max_requests
        self._window = timedelta(seconds=window_seconds)

    def allow_request(self, key: str) -> bool:
        now = datetime.now(timezone.utc)
        bucket = self._bucket[key]
        cutoff = now - self._window
        while bucket and bucket[0] < cutoff:
            bucket.pop(0)
        if len(bucket) >= self._max_requests:
            return False
        bucket.append(now)
        return True
