import threading
from collections import defaultdict
from datetime import datetime, timedelta, timezone

from app.services.email_service import send_admin_security_alert


class LoginRateLimiter:
    def __init__(self, max_attempts: int = 5, block_minutes: int = 10) -> None:
        self._attempts: dict[str, list[datetime]] = defaultdict(list)
        self._blocked_until: dict[str, datetime] = {}
        self._max_attempts = max_attempts
        self._block_duration = timedelta(minutes=block_minutes)
        self._lock = threading.Lock()

    def is_blocked(self, key: str) -> bool:
        now = datetime.now(timezone.utc)
        with self._lock:
            blocked_until = self._blocked_until.get(key)
            if blocked_until:
                if now < blocked_until:
                    return True
                del self._blocked_until[key]
                self._attempts[key] = []
        return False

    def record_failure(self, key: str) -> None:
        now = datetime.now(timezone.utc)
        should_alert = False
        with self._lock:
            self._attempts[key].append(now)
            if len(self._attempts[key]) >= self._max_attempts:
                self._blocked_until[key] = now + self._block_duration
                self._attempts[key] = []
                should_alert = True
        if should_alert:
            threading.Thread(
                target=send_admin_security_alert,
                kwargs={
                    "subject": f"DDVS Security Alert: Login brute force blocked - {key}",
                    "body": (
                        "<p>A login brute force attempt was detected and blocked.</p>"
                        f"<ul><li><strong>Key (IP:email):</strong> {key}</li>"
                        f"<li><strong>Time:</strong> {now.isoformat()}</li></ul>"
                    ),
                },
                daemon=True,
            ).start()

    def record_success(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)
            self._blocked_until.pop(key, None)
