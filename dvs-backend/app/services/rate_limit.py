import threading
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from app.services.email_service import send_admin_security_alert


class InMemoryRateLimiter:
    def __init__(self, max_requests: int = 45, window_seconds: int = 60) -> None:
        # Use deques for O(1) popleft instead of O(n) list.pop(0)
        self._bucket: dict[str, deque] = defaultdict(deque)
        self._blocked: dict[str, deque] = defaultdict(deque)
        self._max_requests = max_requests
        self._window = timedelta(seconds=window_seconds)
        self._alert_window = timedelta(minutes=5)
        self._lock = threading.Lock()
        self._cleanup_stop_event = threading.Event()
        self._cleanup_thread = threading.Thread(target=self._cleanup_loop, daemon=True)
        self._cleanup_thread.start()

    def allow_request(self, key: str) -> bool:
        now = datetime.now(timezone.utc)
        cutoff = now - self._window
        should_alert = False
        allowed = False
        with self._lock:
            bucket = self._bucket[key]
            while bucket and bucket[0] < cutoff:
                bucket.popleft()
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
            blocked.popleft()
        blocked.append(now)
        return len(blocked) == 3

    def _send_rate_limit_alert(self, key: str, now: datetime) -> None:
        """Send a security alert when a key hits the alert threshold.

        SECURITY (A07): This method was missing, causing AttributeError (500)
        after 3 blocked requests.  Alert delivery failure must never turn an
        intentional block into an unhandled server error.
        """
        try:
            # Redact the key to avoid logging sensitive identifiers (email, IP)
            safe_key = key.split(":")[0] if ":" in key else "<redacted>"
            # In its own thread, like the Redis limiter: a slow mail server must not hold up the request.
            threading.Thread(
                target=send_admin_security_alert,
                kwargs={
                    "subject": f"DDVS Security Alert: Rate limit repeated - {safe_key}",
                    "body": (
                        "<p>A requester was rate limited 3 or more times in 5 minutes.</p>"
                        f"<ul><li><strong>Limit:</strong> {safe_key}</li>"
                        f"<li><strong>Time:</strong> {now.isoformat()}</li></ul>"
                    ),
                },
                daemon=True,
            ).start()
        except Exception as exc:  # noqa: BLE001
            # Email / alert failure must not change the limiter's decision
            import logging
            logging.getLogger(__name__).warning(
                "Rate limit alert delivery failed (non-fatal): %s", exc
            )

    def _cleanup_loop(self) -> None:
        """Background thread that periodically removes expired entries to prevent memory leak."""
        cleanup_interval = 300  # Clean up every 5 minutes
        while not self._cleanup_stop_event.is_set():
            # Use Event.wait so stop() can interrupt the sleep immediately
            self._cleanup_stop_event.wait(timeout=cleanup_interval)
            if not self._cleanup_stop_event.is_set():
                self._perform_cleanup()

    def _perform_cleanup(self) -> None:
        """Remove entries that have expired from both bucket and blocked dicts."""
        now = datetime.now(timezone.utc)
        cutoff_bucket = now - self._window
        cutoff_blocked = now - self._alert_window
        
        with self._lock:
            # Clean up bucket entries that are entirely expired
            expired_keys = [
                k for k, times in self._bucket.items()
                if not times or all(t < cutoff_bucket for t in times)
            ]
            for k in expired_keys:
                del self._bucket[k]

            # Clean up blocked entries that are entirely expired
            expired_blocked_keys = [
                k for k, times in self._blocked.items()
                if not times or all(t < cutoff_blocked for t in times)
            ]
            for k in expired_blocked_keys:
                del self._blocked[k]

    def stop(self) -> None:
        """Stop the cleanup thread gracefully."""
        self._cleanup_stop_event.set()
        if self._cleanup_thread.is_alive():
            self._cleanup_thread.join(timeout=1)
