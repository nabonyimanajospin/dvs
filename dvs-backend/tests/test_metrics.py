import pytest
from fastapi.testclient import TestClient
from unittest.mock import patch

from app.main import app
from app.core.config import settings


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_metrics_open_when_token_empty(client: TestClient):
    with patch.object(settings, "METRICS_TOKEN", ""):
        resp = client.get("/api/v1/metrics")
        assert resp.status_code == 200
        assert "ddvs_up" in resp.text


def test_metrics_auth_gate_when_token_set(client: TestClient):
    with patch.object(settings, "METRICS_TOKEN", "secret-prometheus-token-123"):
        # 1. Anonymous request -> 401
        anon_resp = client.get("/api/v1/metrics")
        assert anon_resp.status_code == 401
        assert "Unauthorized" in anon_resp.text

        # 2. Wrong token -> 401
        wrong_resp = client.get(
            "/api/v1/metrics",
            headers={"Authorization": "Bearer wrong-token"},
        )
        assert wrong_resp.status_code == 401

        # 3. Correct token via Bearer -> 200
        good_resp = client.get(
            "/api/v1/metrics",
            headers={"Authorization": "Bearer secret-prometheus-token-123"},
        )
        assert good_resp.status_code == 200
        assert "ddvs_up" in good_resp.text

        # 4. Correct token via X-Metrics-Token header -> 200
        x_token_resp = client.get(
            "/api/v1/metrics",
            headers={"X-Metrics-Token": "secret-prometheus-token-123"},
        )
        assert x_token_resp.status_code == 200
        assert "ddvs_up" in x_token_resp.text
