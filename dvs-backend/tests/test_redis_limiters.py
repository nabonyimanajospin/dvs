"""The Redis limiters: the same decisions as in memory, and safe when Redis goes away.

The stand-in below keeps only what the limiters use. It is not a mock of the answers: the counting is real.
"""
import threading
import time

import pytest

from app.services import login_limiter_redis, rate_limit, rate_limit_redis
from app.services.login_limiter_redis import RedisLoginRateLimiter
from app.services.rate_limit import InMemoryRateLimiter
from app.services.rate_limit_redis import RedisRateLimiter


class TinyRedis:
    def __init__(self):
        self.data, self.ends, self.down = {}, {}, False

    def _ready(self, key=None):
        if self.down:
            raise ConnectionError("redis is down")
        if key in self.ends and self.ends[key] <= time.time():
            self.data.pop(key, None)
            del self.ends[key]

    def ping(self):
        self._ready()

    def incr(self, key):
        self._ready(key)
        self.data[key] = int(self.data.get(key, 0)) + 1
        return self.data[key]

    def expire(self, key, seconds):
        self._ready(key)
        if key in self.data:
            self.ends[key] = time.time() + seconds

    def setex(self, key, seconds, value):
        self._ready(key)
        self.data[key], self.ends[key] = value, time.time() + seconds

    def exists(self, key):
        self._ready(key)
        return int(key in self.data)

    def delete(self, *keys):
        self._ready()
        for key in keys:
            self.data.pop(key, None)
            self.ends.pop(key, None)

    def zadd(self, key, members):
        self._ready(key)
        self.data.setdefault(key, {}).update(members)

    def zcard(self, key):
        self._ready(key)
        return len(self.data.get(key, {}))

    def zremrangebyscore(self, key, low, high):
        self._ready(key)
        kept = {m: s for m, s in self.data.get(key, {}).items() if not low <= s <= high}
        self.data[key] = kept

    def pipeline(self):
        outer, calls = self, []

        class Pipe:
            def __getattr__(self, name):
                return lambda *args: calls.append((name, args))

            def execute(self):
                return [getattr(outer, name)(*args) for name, args in calls]

        return Pipe()


@pytest.fixture
def server(monkeypatch):
    fake = TinyRedis()

    class Library:
        class Redis:
            @staticmethod
            def from_url(_url, **_options):
                return fake

    for module in (rate_limit_redis, login_limiter_redis):
        monkeypatch.setattr(module, "redis", Library)
        monkeypatch.setattr(module.settings, "REDIS_SECURITY_STATE_URL", "redis://test")
    return fake


@pytest.fixture
def alerts(monkeypatch):
    """Every alert goes through the real signature, so a wrong call is seen here."""
    sent, arrived = [], threading.Event()

    def take(subject, body):
        sent.append((subject, body))
        arrived.set()

    for module in (rate_limit, rate_limit_redis, login_limiter_redis):
        monkeypatch.setattr(module, "send_admin_security_alert", take)
    sent_and_wait = type("Alerts", (), {"sent": sent, "wait": staticmethod(lambda: arrived.wait(3))})
    return sent_and_wait


def test_requests_over_the_limit_are_refused_and_other_callers_are_not_affected(server, alerts):
    limiter = RedisRateLimiter(max_requests=2, window_seconds=60)
    assert [limiter.allow_request("1.1.1.1") for _ in range(3)] == [True, True, False]
    assert limiter.allow_request("2.2.2.2") is True


def test_two_copies_of_the_app_share_one_limit(server):
    first, second = RedisRateLimiter(max_requests=2), RedisRateLimiter(max_requests=2)
    assert [first.allow_request("ip"), second.allow_request("ip"), first.allow_request("ip")] == [True, True, False]


def test_the_limit_opens_again_when_the_window_has_passed(server, monkeypatch):
    limiter = RedisRateLimiter(max_requests=1, window_seconds=60)
    assert limiter.allow_request("ip") and not limiter.allow_request("ip")
    later = time.time_ns() + 61 * 1_000_000_000
    monkeypatch.setattr(rate_limit_redis.time, "time_ns", lambda: later)
    assert limiter.allow_request("ip") is True


def test_if_redis_goes_away_requests_are_still_limited(server):
    limiter = RedisRateLimiter(max_requests=2)
    server.down = True
    assert [limiter.allow_request("ip") for _ in range(3)] == [True, True, False]


def test_if_redis_is_not_there_at_start_the_limiters_work_in_memory(server):
    server.down = True
    limiter, login = RedisRateLimiter(max_requests=1), RedisLoginRateLimiter(max_attempts=1)
    server.down = False
    assert [limiter.allow_request("ip"), limiter.allow_request("ip")] == [True, False]
    login.record_failure("ip:a@b.test")
    assert login.is_blocked("ip:a@b.test") and server.data == {}


@pytest.mark.parametrize("kind", [RedisRateLimiter, InMemoryRateLimiter])
def test_the_administrator_is_told_once_after_three_refusals(server, alerts, kind):
    limiter = kind(max_requests=1)
    for _ in range(6):
        limiter.allow_request("verify:9.9.9.9")
    assert alerts.wait()
    time.sleep(0.05)
    [(subject, body)] = alerts.sent
    assert "Security Alert" in subject and "limited" in body


def test_too_many_wrong_passwords_block_that_person_only_and_tell_the_administrator(server, alerts):
    limiter = RedisLoginRateLimiter(max_attempts=3, block_minutes=10)
    for _ in range(2):
        limiter.record_failure("ip:a@b.test")
    assert not limiter.is_blocked("ip:a@b.test")
    limiter.record_failure("ip:a@b.test")
    assert limiter.is_blocked("ip:a@b.test") and not limiter.is_blocked("ip:c@d.test")
    assert alerts.wait() and "brute force" in alerts.sent[0][0]


def test_a_block_ends_after_its_time(server, alerts, monkeypatch):
    limiter = RedisLoginRateLimiter(max_attempts=1, block_minutes=10)
    limiter.record_failure("k")
    assert limiter.is_blocked("k")
    now = time.time()
    monkeypatch.setattr(time, "time", lambda: now + 601)
    assert not limiter.is_blocked("k")


def test_a_correct_password_clears_earlier_mistakes(server, alerts):
    limiter = RedisLoginRateLimiter(max_attempts=3)
    for _ in range(2):
        limiter.record_failure("k")
    limiter.record_success("k")
    for _ in range(2):
        limiter.record_failure("k")
    assert not limiter.is_blocked("k")


def test_wrong_passwords_still_block_when_redis_goes_away(server, monkeypatch):
    monkeypatch.setattr("app.services.login_limiter.send_admin_security_alert", lambda **_: None)
    limiter = RedisLoginRateLimiter(max_attempts=2)
    server.down = True
    for _ in range(2):
        limiter.record_failure("k")
    assert limiter.is_blocked("k")
    limiter.record_success("k")
    assert not limiter.is_blocked("k")
