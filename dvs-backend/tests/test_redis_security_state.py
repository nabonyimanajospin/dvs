from unittest.mock import MagicMock, patch
import pytest

from app.core.config import settings
from app.services.login_limiter_redis import RedisLoginRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter


def test_login_limiter_uses_security_state_url():
    with patch("app.services.login_limiter_redis.redis") as mock_redis:
        mock_client = MagicMock()
        mock_redis.Redis.from_url.return_value = mock_client
        mock_client.ping.return_value = True

        with patch.object(settings, "REDIS_SECURITY_STATE_URL", "redis://localhost:6379/1"), \
             patch.object(settings, "REDIS_URL", "redis://localhost:6379/0"):
            limiter = RedisLoginRateLimiter(max_attempts=5, block_minutes=10)
            mock_redis.Redis.from_url.assert_called_once_with(
                "redis://localhost:6379/1",
                decode_responses=True,
                socket_connect_timeout=0.2,
                socket_timeout=0.2,
            )


def test_rate_limiter_uses_security_state_url():
    with patch("app.services.rate_limit_redis.redis") as mock_redis:
        mock_client = MagicMock()
        mock_redis.Redis.from_url.return_value = mock_client
        mock_client.ping.return_value = True

        with patch.object(settings, "REDIS_SECURITY_STATE_URL", "redis://localhost:6379/1"), \
             patch.object(settings, "REDIS_URL", "redis://localhost:6379/0"):
            limiter = RedisRateLimiter(max_requests=10, window_seconds=60)
            mock_redis.Redis.from_url.assert_called_once_with(
                "redis://localhost:6379/1",
                decode_responses=True,
                socket_connect_timeout=0.2,
                socket_timeout=0.2,
            )
