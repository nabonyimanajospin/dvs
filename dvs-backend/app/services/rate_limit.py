import threading
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from app.services.email_service import send_admin_security_alert


class InMemoryRateLimiter:
    def __init__(self, max_requests: int = 45, window_seconds: int = 60) -> None:
        self._bucket: dict[str, list[datetime]] = defaultdict(list)
        self._blocked: dict[str, list[datetime]] = defaultdict(list)
        self._max_requests = max_requests
        self._window = timedelta(seconds=window_seconds)
        self._alert_window = timedelta(minutes=5)
        self._lock = threading.Lock()

    def allow_request(self, key: str) -> bool:
        now = datetime.now(timezone.utc)
        cutoff = now - self._window
        should_alert = False
        allowed = False
        with self._lock:
            bucket = self._bucket[key]
            while bucket and bucket[0] < cutoff:
                bucket.pop(0)
            if len(bucket) >= self._max_requests:
                should_alert = self._record_block_locked(key, now)
            else:
                bucket.append(now)
                allowed = True
        if should_alert:
            self._send_rate_limit_alert(key, now)
        return allowed

    def _record_block_locked(self, key: str, now: datetime) -> bool:
        cutoff = now - self._alert_window
        blocked = self._blocked[key]
        while blocked and blocked[0] < cutoff:
            blocked.pop(0)
        blocked.append(now)
        return len(blocked) == 3

    @staticmethod
    def _send_rate_limit_alert(key: str, now: datetime) -> None:
        threading.Thread(
            target=send_admin_security_alert,
            kwargs={
                "subject": f"DVS Security Alert: Verification rate limit repeated - {key}",
                "body": (
                    "<p>A public verification requester was rate limited repeatedly.</p>"
                    f"<ul><li><strong>Requester IP:</strong> {key}</li>"
                    f"<li><strong>Time:</strong> {now.isoformat()}</li></ul>"
                ),
            },
            daemon=True,
        ).start()
