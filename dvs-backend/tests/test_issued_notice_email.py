"""The email a holder gets when a document is issued."""
from unittest.mock import patch

from app.services import email_service


def test_names_are_written_as_text_not_markup():
    sent = {}

    def capture(to, subject, body):
        sent.update(to=to, subject=subject, body=body)

    with patch.object(email_service, "_send_email", capture):
        email_service.send_document_registered_student_notice(
            holder_name="<script>alert(1)</script> Alice",
            to_email="alice@example.com",
            public_document_id="RTB-CRT-2026-ABC",
            institution_name="A & B <Institute>",
            document_type="Certificate",
        )

    assert "<script>" not in sent["body"]
    assert "&lt;script&gt;" in sent["body"]
    assert "A &amp; B &lt;Institute&gt;" in sent["body"]
    assert "RTB-CRT-2026-ABC" in sent["body"]
