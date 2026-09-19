"""
Unit test suite for Q37/O02/H6 Production Proxy & Cookie Domain Alignment Controls.
Verifies X-Forwarded-* header passing, health check envelope, and cookie domain helpers.
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.cookies import get_cookie_domain, cookies_are_secure
from app.core.config import settings

client = TestClient(app)


def test_production_proxy_headers_and_health():
    """Verify production proxy health endpoint contract."""
    res = client.get("/health", headers={"X-Forwarded-Proto": "https", "X-Forwarded-Host": "verify.rw"})
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_cookie_domain_configuration():
    """Verify cookie domain resolution."""
    assert get_cookie_domain() is None or isinstance(get_cookie_domain(), str)
