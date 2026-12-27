"""Support messages between an institution and the platform administrator, against the real database."""
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.models.support import SupportMessage
from app.models.user import User
from app.services import support_service as support


@pytest.fixture
def people(db):
    def institution(code):
        row = Institution(name=f"{code} College", code=code, official_email=f"office@{code.lower()}.test", status=InstitutionStatus.approved)
        db.add(row)
        db.flush()
        return row

    def user(role, inst=None, name=None):
        row = User(email=f"{name or role.value}@{inst.code.lower() if inst else 'ddvs'}.test", role=role, password_hash="x",
                   institution_id=inst.id if inst else None, is_active=True)
        db.add(row)
        db.flush()
        return row

    one, two = institution("SUPA"), institution("SUPB")
    return {
        "one": one, "two": two,
        "admin": user(UserRole.institution_admin, one),
        "registrar": user(UserRole.registrar, one),
        "auditor": user(UserRole.auditor, one),
        "other_admin": user(UserRole.institution_admin, two),
        "boss": user(UserRole.super_admin),
    }


def _send(db, people, who="registrar", **changes):
    sender = people[who]
    values = {"institution_id": sender.institution_id, "sender": sender, "subject": "  Batch problem ", "body": "The batch page shows an error."}
    return support.create_support_message(db, **{**values, **changes})


def test_a_message_is_saved_audited_with_its_own_id_and_both_sides_are_emailed(db, people):
    sent = _send(db, people)
    assert (sent["subject"], sent["status"], sent["sender_email"]) == ("Batch problem", "open", people["registrar"].email)

    entry = db.query(AuditLog).filter(AuditLog.action == "support.message_created").one()
    assert entry.target_id == sent["id"]  # it used to be the text "None"

    recipients = {row.recipient for row in db.query(EmailOutbox).all()}
    assert people["one"].official_email in recipients
    assert support.settings.SUPER_ADMIN_EMAIL.lower() in recipients


@pytest.mark.parametrize("changes, status", [
    ({"subject": " a "}, 400),
    ({"body": "too short"}, 400),
])
def test_a_message_that_says_too_little_is_refused(db, people, changes, status):
    with pytest.raises(HTTPException) as refused:
        _send(db, people, **changes)
    assert refused.value.status_code == status
    assert db.query(SupportMessage).count() == 0


def test_nobody_can_write_in_the_name_of_another_institution(db, people):
    for who, institution in (("registrar", people["two"].id), ("boss", people["one"].id)):
        with pytest.raises(HTTPException) as refused:
            _send(db, people, who, institution_id=institution)
        assert refused.value.status_code == 403


def test_the_hourly_limit_counts_only_the_last_hour(db, people):
    for _ in range(support.SUPPORT_MESSAGES_PER_HOUR):
        _send(db, people)
    with pytest.raises(HTTPException) as refused:
        _send(db, people)
    assert refused.value.status_code == 429
    _send(db, people, "auditor")  # a colleague has a limit of their own

    db.query(SupportMessage).update({SupportMessage.created_at: support._now() - timedelta(hours=2)})
    assert _send(db, people)["status"] == "open"


def test_admins_see_their_whole_institution_and_other_staff_only_their_own_messages(db, people):
    _send(db, people, "registrar", subject="From registrar")
    _send(db, people, "auditor", subject="From auditor")
    _send(db, people, "other_admin", subject="From elsewhere")

    def subjects(who):
        return {m["subject"] for m in support.list_institution_support_messages(db, people[who])}

    assert subjects("admin") == {"From registrar", "From auditor"}
    assert subjects("registrar") == {"From registrar"}
    assert subjects("other_admin") == {"From elsewhere"}
    with pytest.raises(HTTPException) as refused:
        support.list_institution_support_messages(db, people["boss"])
    assert refused.value.status_code == 403


def test_reading_and_answering_a_message(db, people):
    first, second = _send(db, people, subject="First one"), _send(db, people, "other_admin", subject="Second one")
    inbox = support.list_admin_support_messages(db)
    assert inbox["unread_count"] == 2
    assert {m["institution_code"] for m in inbox["messages"]} == {"SUPA", "SUPB"}

    read = support.mark_support_message_read(db, support.UUID(first["id"]), actor=people["boss"])
    assert read["status"] == "read" and read["admin_read_at"]
    assert [m["subject"] for m in support.list_admin_support_messages(db, unread_only=True)["messages"]] == ["Second one"]

    answered = support.reply_to_support_message(db, support.UUID(first["id"]), actor=people["boss"], body="  Please refresh the page and try again. ")
    assert answered["status"] == "answered"
    assert answered["replies"][0]["body"] == "Please refresh the page and try again."
    assert answered["replies"][0]["author_email"] == people["boss"].email
    assert db.query(EmailOutbox).filter(EmailOutbox.recipient == people["registrar"].email).count() == 1

    # Reading it again later must not put an answered message back to "read".
    assert support.mark_support_message_read(db, support.UUID(first["id"]), actor=people["boss"])["status"] == "answered"
    # The institution sees the reply, but not the administrator's address.
    [seen] = support.list_institution_support_messages(db, people["registrar"])
    assert seen["unread_reply_count"] == 1 and seen["replies"][0]["author_email"] is None
    assert second["id"] != first["id"]


def test_replies_are_marked_read_only_by_people_who_may_see_the_message(db, people):
    message = support.UUID(_send(db, people)["id"])
    support.reply_to_support_message(db, message, actor=people["boss"], body="Here is the answer you need.")

    for who in ("other_admin", "auditor"):
        with pytest.raises(HTTPException) as refused:
            support.mark_support_replies_read(db, message, actor=people[who])
        assert refused.value.status_code == 404
    assert support.list_institution_support_messages(db, people["registrar"])[0]["unread_reply_count"] == 1

    assert support.mark_support_replies_read(db, message, actor=people["registrar"])["unread_reply_count"] == 0


def test_replies_that_are_too_short_too_long_or_to_nothing_are_refused(db, people):
    message = support.UUID(_send(db, people)["id"])
    for target, body, status in ((message, "ok", 400), (message, "x" * 5001, 400), (uuid4(), "A complete answer.", 404)):
        with pytest.raises(HTTPException) as refused:
            support.reply_to_support_message(db, target, actor=people["boss"], body=body)
        assert refused.value.status_code == status
    with pytest.raises(HTTPException) as missing:
        support.mark_support_message_read(db, uuid4(), actor=people["boss"])
    assert missing.value.status_code == 404
