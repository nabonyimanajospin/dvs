"""The platform administrator can delete a support message; the audit log keeps who did it, never what was said (real PostgreSQL)."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.support import SupportMessage, SupportReply
from app.models.user import User

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
SECRET_TEXT = "private words that must not reach the audit log"


@pytest.fixture
def world(db):
    tag = uuid.uuid4().hex[:6]
    inst = Institution(name=f"Support College {tag}", code=f"SU{tag[:4].upper()}", official_email=f"su-{tag}@test.example", status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    root = User(email=f"root-{tag}@test.example", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    staff = User(email=f"admin-{tag}@test.example", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id, password_changed_at=NOW)
    db.add_all([root, staff])
    db.flush()
    message = SupportMessage(institution_id=inst.id, sender_user_id=staff.id, sender_role="institution_admin", subject="Help with a certificate", body=SECRET_TEXT)
    db.add(message)
    db.flush()
    db.add_all([
        SupportReply(message_id=message.id, author_user_id=root.id, author_role="super_admin", body=SECRET_TEXT + " (reply one)"),
        SupportReply(message_id=message.id, author_user_id=root.id, author_role="super_admin", body=SECRET_TEXT + " (reply two)"),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    state = {"user": root}
    app.dependency_overrides[deps.get_current_user] = lambda: state["user"]
    try:
        yield {"state": state, "root": root, "staff": staff, "message": message}
    finally:
        app.dependency_overrides.clear()


def _delete(message_id):
    return TestClient(app, raise_server_exceptions=False).delete(f"/api/v1/admin/support/messages/{message_id}")


def test_deleting_removes_the_message_and_all_its_replies(world, db):
    mid = world["message"].id
    assert _delete(mid).status_code == 200
    db.expire_all()
    assert db.query(SupportMessage).filter(SupportMessage.id == mid).count() == 0
    assert db.query(SupportReply).filter(SupportReply.message_id == mid).count() == 0


def test_the_audit_log_keeps_who_and_the_subject_but_never_the_text(world, db):
    _delete(world["message"].id)
    entry = db.query(AuditLog).filter(AuditLog.action == "support.message_deleted", AuditLog.actor_user_id == world["root"].id).one()
    assert "Help with a certificate" in entry.metadata_json and '"replies": 2' in entry.metadata_json.replace('":2', '": 2')
    assert SECRET_TEXT not in (entry.metadata_json or "")


def test_a_message_that_is_not_there_is_a_clean_404(world):
    assert _delete(uuid.uuid4()).status_code == 404


def test_deleting_twice_is_not_an_error_for_the_system_just_a_404(world):
    assert _delete(world["message"].id).status_code == 200
    assert _delete(world["message"].id).status_code == 404


def test_only_the_platform_administrator_can_delete_messages(world, db):
    world["state"]["user"] = world["staff"]
    assert _delete(world["message"].id).status_code == 403
    assert db.query(SupportMessage).filter(SupportMessage.id == world["message"].id).count() == 1
    assert TestClient(app).delete(f"/api/v1/admin/support/messages/{world['message'].id}").status_code in (401, 403)
