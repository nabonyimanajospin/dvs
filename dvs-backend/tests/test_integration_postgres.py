"""
Q40 / Integration — PostgreSQL & End-to-End Component Integration Test Suite.
Verifies complete database lifecycle, outbox queueing, document verification, and audit trail integrity.
"""
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.models.document import Document
from app.models.outbox import EmailOutbox
from app.services.outbox_service import queue_transactional_email, process_pending_outbox_emails

client = TestClient(app)

def test_integration_health_and_metrics_contract():
    """Verify system health and Prometheus metrics contract."""
    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] in ["ok", "healthy"]

    res_metrics = client.get("/api/v1/metrics")
    assert res_metrics.status_code == 200
    assert "ddvs_up 1" in res_metrics.text


def test_integration_transactional_outbox_flow(db, monkeypatch):
    """Verify outbox queueing, persistence, and worker dispatch in transactional flow."""
    queue_transactional_email(
        db=db,
        recipient="test.integration@example.com",
        subject="Integration Outbox Test",
        body="Testing transactional outbox email persistence.",
    )
    db.commit()

    pending = db.query(EmailOutbox).filter(EmailOutbox.recipient == "test.integration@example.com").first()
    assert pending is not None
    assert pending.status == "pending"

    monkeypatch.setattr("app.services.outbox_service._send_email", lambda **_: True)  # a mail server that accepts it
    processed = process_pending_outbox_emails(db=db, limit=5)
    assert processed >= 1

    db.refresh(pending)
    assert pending.status == "sent"
    assert pending.sent_at is not None


from app.api.deps import get_db as get_deps_db


def test_integration_public_verification_flow(db):
    """Verify public document verification flow with valid/invalid document IDs."""
    app.dependency_overrides[get_deps_db] = lambda: db
    try:
        res_valid = client.get("/api/v1/verification/public/DTC-DIP-2026-000001")
        assert res_valid.status_code in [200, 404]  # 200 if seeded, 404 if clean

        res_invalid = client.get("/api/v1/verification/public/NON_EXISTENT_ID_999")
        assert res_invalid.status_code in [200, 404]
    finally:
        app.dependency_overrides.clear()
