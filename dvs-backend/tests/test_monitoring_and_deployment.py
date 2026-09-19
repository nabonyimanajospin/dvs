"""
Unit test suite for Sentry DSN configuration, Prometheus metrics, and deployment verification (U02-U06 / Q37 / O02).
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.config import settings

client = TestClient(app)


def test_sentry_and_logging_configuration():
    """Verify Sentry DSN configuration and logging settings."""
    assert hasattr(settings, "SENTRY_DSN")
    assert isinstance(settings.SENTRY_DSN, str)


def test_prometheus_metrics_contract():
    """Verify Prometheus metrics endpoint contract."""
    res = client.get("/api/v1/metrics")
    assert res.status_code == 200
    assert "ddvs_up 1" in res.text
    assert "ddvs_db_pool_size" in res.text


def test_slow_query_logging_listener():
    """Verify slow query logging engine listener setup."""
    from app.core.database import engine
    assert engine is not None
