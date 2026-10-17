"""Who sees which notice: severity and audience, withdrawn and expired ones hidden."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.models.announcement import Announcement
from app.schemas.admin_operations import AnnouncementCreate
from app.services.announcement_service import list_announcements, publish_announcement, withdraw_announcement

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def _actor(db):
    from app.models.enums import UserRole
    from app.models.user import User

    user = User(email=f"sa-{uuid4().hex[:6]}@dvs.test", password_hash="x", role=UserRole.super_admin, password_changed_at=NOW)
    db.add(user)
    db.flush()
    return user


def _publish(db, actor, title, **extra):
    return publish_announcement(db, AnnouncementCreate(title=title, body="A notice long enough to be valid.", **extra), actor)


def test_each_audience_sees_only_its_own_notices(db):
    actor = _actor(db)
    _publish(db, actor, "For staff")
    _publish(db, actor, "For the public", audience="public", severity="warning")
    _publish(db, actor, "For everyone", audience="all", severity="critical")

    staff = {item["title"] for item in list_announcements(db, for_audience="institutions")["items"]}
    public = {item["title"] for item in list_announcements(db, for_audience="public")["items"]}
    assert staff == {"For staff", "For everyone"}
    assert public == {"For the public", "For everyone"}


def test_severity_and_audience_are_carried_and_default_to_the_old_behaviour(db):
    actor = _actor(db)
    plain = _publish(db, actor, "Plain notice")
    assert (plain["severity"], plain["audience"]) == ("info", "institutions")
    loud = _publish(db, actor, "Loud notice", severity="critical", audience="all")
    assert (loud["severity"], loud["audience"]) == ("critical", "all")


def test_withdrawn_and_expired_notices_disappear_everywhere(db):
    actor = _actor(db)
    gone = _publish(db, actor, "Withdrawn soon", audience="all")
    withdraw_announcement(db, __import__("uuid").UUID(gone["id"]), actor)
    db.add(Announcement(title="Already over", body="Expired a while ago.", audience="all", expires_at=NOW - timedelta(hours=1)))
    db.flush()
    for audience in ("institutions", "public"):
        titles = {item["title"] for item in list_announcements(db, for_audience=audience)["items"]}
        assert "Withdrawn soon" not in titles and "Already over" not in titles


def test_an_unknown_severity_or_audience_is_refused():
    for bad in ({"severity": "urgent"}, {"audience": "everybody"}):
        with pytest.raises(ValidationError):
            AnnouncementCreate(title="Valid title", body="A notice long enough to be valid.", **bad)
