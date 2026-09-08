import threading
import time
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
        # Start background cleanup thread to prevent memory leak
        self._cleanup_stop_event = threading.Event()
        # SECURITY: Pass target as keyword argument for Python 3.12 compatibility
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

    def _cleanup_loop(self) -> None:
        """Background thread that periodically removes expired entries to prevent memory leak."""
        cleanup_interval = 300  # Clean up every 5 minutes
        while not self._cleanup_stop_event.is_set():
            time.sleep(cleanup_interval)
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
