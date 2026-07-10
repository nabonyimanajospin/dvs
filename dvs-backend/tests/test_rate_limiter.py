import time
from app.services.rate_limit import InMemoryRateLimiter


def test_rate_limiter_blocks_after_threshold():
    limiter = InMemoryRateLimiter(max_requests=2, window_seconds=60)
    assert limiter.allow_request("1.1.1.1") is True
    assert limiter.allow_request("1.1.1.1") is True
    assert limiter.allow_request("1.1.1.1") is False


def test_rate_limiter_allows_different_keys_independently():
    limiter = InMemoryRateLimiter(max_requests=1, window_seconds=60)
    assert limiter.allow_request("2.2.2.2") is True
    assert limiter.allow_request("3.3.3.3") is True  # different key, not blocked
    assert limiter.allow_request("2.2.2.2") is False  # same key, now blocked


def test_rate_limiter_resets_after_window_expires():
    """Requests within a new window are allowed after the old window expires."""
    limiter = InMemoryRateLimiter(max_requests=1, window_seconds=1)
    assert limiter.allow_request("4.4.4.4") is True
    assert limiter.allow_request("4.4.4.4") is False  # blocked within window
    time.sleep(1.1)  # wait for window to expire
    assert limiter.allow_request("4.4.4.4") is True   # window reset, allowed again
