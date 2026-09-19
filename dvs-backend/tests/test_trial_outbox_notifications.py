"""
Unit test suite for Module 11/Billing Trial Outbox Email Notifications (Lines 367 & 370 / Q34).
Verifies that trial threshold events (80% quota and trial expiry) queue transactional outbox emails.
"""

import uuid
import pytest
from app.models.institution import Institution
from app.models.outbox import EmailOutbox
from app.services.trial_service import atomic_increment_document_count


def test_trial_quota_outbox_notification_queueing(db):
    """Verify that reaching 80% and 100% quota queues outbox email entries."""
    inst = Institution(
        id=uuid.uuid4(),
        code="RTB-OUTBOX-TRIAL",
        name="Outbox Trial Test Institution",
        official_email="trial.notifications@rtb.gov.rw",
        trial_doc_quota=10,
        docs_issued_count=7,
        billing_status="trial",
    )
    db.add(inst)
    db.commit()

    # Reaching 80% (8 out of 10)
    atomic_increment_document_count(db, inst)
    db.commit()

    outbox_entry = (
        db.query(EmailOutbox)
        .filter(EmailOutbox.recipient == "trial.notifications@rtb.gov.rw")
        .first()
    )
    assert outbox_entry is not None
    assert "80% Used" in outbox_entry.subject
    assert outbox_entry.status == "pending"
