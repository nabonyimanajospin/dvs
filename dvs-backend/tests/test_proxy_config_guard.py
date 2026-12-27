"""The reverse proxy must tell the API the visitor's real address, and must not choke a shared campus network.

The API's own limits (login, OTP, verification) are keyed by IP address. If the proxy kept whatever X-Forwarded-For a
visitor sent, anyone could pick the address the API sees and walk around every one of those limits.
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NGINX = (ROOT / "infra" / "nginx" / "nginx.conf").read_text(encoding="utf-8")
COMPOSE = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")


def test_the_proxy_overwrites_forwarded_for_with_the_real_client_address():
    assert "$proxy_add_x_forwarded_for" not in NGINX, "that variable APPENDS to a header the visitor controls"
    lines = [line for line in NGINX.splitlines() if "proxy_set_header X-Forwarded-For" in line]
    assert lines and all("$remote_addr" in line for line in lines)


def _rate_per_minute(zone: str) -> float:
    match = re.search(rf"zone={zone}:\S+\s+rate=(\d+)r/([sm])", NGINX)
    assert match, f"no rate limit zone named {zone}"
    return int(match.group(1)) * (60 if match.group(2) == "s" else 1)


def test_sign_in_and_student_code_limits_leave_room_for_a_whole_campus_behind_one_address():
    assert _rate_per_minute("auth") >= 30
    assert _rate_per_minute("otp") >= 20


def test_reading_pages_does_not_use_up_the_strict_sign_in_limit():
    """The website asks /auth/me on every page; only the addresses where something can be guessed are strict."""
    general = re.findall(r"location ~ \^/api/v1/auth/\(([a-z|]+)\)\$ \{\s+limit_req zone=api ", NGINX)
    assert general == ["me|refresh|logout"] * 2  # the main address and the api. address
    assert NGINX.count("location /api/v1/auth/ {\n        limit_req zone=auth ") == 2


def test_the_api_container_is_not_reachable_except_through_the_proxy():
    backend = re.search(r"\n  backend:\n(.*?)\n  [a-z]+:\n", COMPOSE, re.S)
    assert backend, "backend service not found in docker-compose.prod.yml"
    assert "\n    ports:" not in backend.group(1), (
        "publishing the API port would let anyone bypass the proxy, and trusted forwarded headers with it"
    )
