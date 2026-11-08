"""Notices that used to be sent from a thread now go on the outbox, and every value they show is escaped."""
from unittest.mock import MagicMock

import pytest

from app.services import email_service
from app.services.outbox_service import queue_email_after_commit

INJECTED = '<script>alert(1)</script><a href="https://evil.test">click</a>'


def test_queueing_after_commit_saves_the_email_and_commits():
    db = MagicMock()
    queue_email_after_commit(db, " Admin@Example.TEST ", "Subject", "<p>Body</p>", kind="test_kind")

    row = db.add.call_args.args[0]
    assert row.recipient == "admin@example.test"
    assert row.status == "pending" and row.payload_metadata == {"kind": "test_kind"}
    db.commit.assert_called_once()


def test_a_queueing_failure_never_undoes_the_action_that_triggered_it():
    db = MagicMock()
    db.commit.side_effect = RuntimeError("database went away")

    queue_email_after_commit(db, "a@example.test", "Subject", "Body", kind="test_kind")  # does not raise

    db.rollback.assert_called_once()


@pytest.mark.parametrize(
    ("builder", "kwargs"),
    [
        (email_service.build_institution_registration_received, {"institution_name": INJECTED}),
        (email_service.build_document_revoked_holder_notice,
         {"holder_name": INJECTED, "public_document_id": "X-1", "institution_name": INJECTED, "reason": INJECTED}),
        (email_service.build_document_disputed_institution_notice,
         {"institution_name": INJECTED, "public_document_id": "X-1", "holder_name": INJECTED}),
        (email_service.build_document_pending_approval_admin_notice,
         {"institution_name": INJECTED, "holder_name": INJECTED, "document_type": "DEG", "public_document_id": "X-1",
          "submitted_by_email": INJECTED, "dashboard_url": "https://ddvs.test/dashboard/documents/pending"}),
        (email_service.build_bulk_pending_approval_admin_notice,
         {"institution_name": INJECTED, "pending_count": 3, "submitted_by_email": INJECTED,
          "dashboard_url": "https://ddvs.test/dashboard/documents/pending"}),
        (email_service.build_support_message_received, {"institution_name": INJECTED, "subject": INJECTED}),
        (email_service.build_admin_support_alert,
         {"institution_name": INJECTED, "institution_code": INJECTED, "sender_email": INJECTED, "subject": INJECTED,
          "body": INJECTED}),
        (email_service.build_support_reply_notification,
         {"institution_name": INJECTED, "subject": INJECTED, "reply_body": INJECTED}),
    ],
)
def test_moved_notices_escape_what_people_typed(builder, kwargs):
    _subject, body = builder(**kwargs)
    assert "<script>" not in body and 'href="https://evil.test"' not in body
    assert "&lt;script&gt;" in body
