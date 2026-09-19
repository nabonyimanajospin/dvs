from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_metrics_endpoint():
    response = client.get("/api/v1/metrics")
    assert response.status_code == 200
    assert "text/plain" in response.headers["content-type"]
    content = response.text
    assert "ddvs_up 1" in content
    assert "ddvs_process_uptime_seconds" in content
    assert "ddvs_process_memory_bytes" in content
    assert "ddvs_db_pool_size" in content
    assert "ddvs_total_documents" in content
    assert "ddvs_total_verifications" in content
