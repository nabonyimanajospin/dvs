"""Temporary administrator access: who may give it, for how long, and how it ends. Real database."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.role_delegation import RoleDelegation
from app.models.user import User
from app.services import delegation_service as delegation


@pytest.fixture
def people(db):
    found = {}
    for code in ("DELA", "DELB"):
        inst = Institution(name=code, code=code, official_email=f"office@{code.lower()}.test", status=InstitutionStatus.approved)
        db.add(inst)
        db.flush()
        for name, role, primary in (("primary", UserRole.institution_admin, True), ("second", UserRole.institution_admin, False),
                                    ("registrar", UserRole.registrar, False), ("auditor", UserRole.auditor, False)):
            user = User(email=f"{name}@{code.lower()}.test", role=role, password_hash="x", institution_id=inst.id, is_active=True, is_primary_admin=primary)
            db.add(user)
            found[f"{name}{'' if code == 'DELA' else '_b'}"] = user
    db.flush()
    return found


def _in(**time):
    return delegation._now() + timedelta(**time)


def _grant(db, people, to="registrar", by="primary", expires=None):
    return delegation.grant_admin_delegation(db, actor=people[by], grantee_user_id=people[to].id, expires_at=expires or _in(days=2))


def _refused(call, status):
    with pytest.raises(HTTPException) as refused:
        call()
    assert refused.value.status_code == status


def test_a_grant_is_saved_and_audited(db, people):
    row = _grant(db, people)
    assert (row.grantee_user_id, row.grantor_user_id, row.revoked_at) == (people["registrar"].id, people["primary"].id, None)
    assert db.query(AuditLog).filter(AuditLog.action == "user.delegation_granted").one().metadata_json.count(str(row.id)) == 1


def test_a_time_given_for_kigali_is_stored_as_the_same_moment_in_utc(db, people):
    kigali = timezone(timedelta(hours=2))
    moment = datetime.now(kigali).replace(microsecond=0) + timedelta(days=1)
    assert _grant(db, people, expires=moment).expires_at == moment.astimezone(timezone.utc).replace(tzinfo=None)
    # One hour ago in Kigali is not "one hour from now" because the clock there reads later.
    _refused(lambda: _grant(db, people, expires=datetime.now(kigali) - timedelta(hours=1)), 400)


@pytest.mark.parametrize("by, to, status", [
    ("second", "registrar", 403),      # an administrator, but not the primary one
    ("registrar", "auditor", 403),
    ("primary", "primary", 400),       # to themselves
    ("primary", "second", 400),        # already an administrator
    ("primary", "registrar_b", 404),   # works for another institution
])
def test_only_the_primary_admin_can_grant_and_only_to_their_own_staff(db, people, by, to, status):
    _refused(lambda: _grant(db, people, to=to, by=by), status)
    assert db.query(RoleDelegation).count() == 0


def test_people_who_left_or_were_switched_off_cannot_receive_access(db, people):
    people["registrar"].is_active = False
    people["auditor"].deleted_at = delegation._now()
    db.flush()
    _refused(lambda: _grant(db, people), 404)
    _refused(lambda: _grant(db, people, to="auditor"), 404)


def test_the_length_must_be_in_the_future_and_at_most_the_maximum(db, people):
    _refused(lambda: _grant(db, people, expires=_in(minutes=-1)), 400)
    _refused(lambda: _grant(db, people, expires=_in(days=delegation.MAX_DELEGATION_DAYS, hours=1)), 400)
    assert _grant(db, people, expires=_in(days=delegation.MAX_DELEGATION_DAYS, minutes=-1))


def test_a_new_grant_replaces_the_old_one(db, people):
    old, new = _grant(db, people), _grant(db, people, expires=_in(days=5))
    db.refresh(old)
    assert old.revoked_at is not None and new.revoked_at is None
    assert {r.id for r in delegation.list_institution_delegations(db, people["primary"].institution_id)} == {old.id, new.id}
    assert delegation.list_institution_delegations(db, people["primary_b"].institution_id) == []


def test_taking_access_back(db, people):
    row = _grant(db, people)
    _refused(lambda: delegation.revoke_admin_delegation(db, actor=people["primary_b"], delegation_id=row.id), 404)
    _refused(lambda: delegation.revoke_admin_delegation(db, actor=people["second"], delegation_id=row.id), 403)
    _refused(lambda: delegation.revoke_admin_delegation(db, actor=people["primary"], delegation_id=uuid4()), 404)

    assert delegation.revoke_admin_delegation(db, actor=people["primary"], delegation_id=row.id).revoked_at is not None
    _refused(lambda: delegation.revoke_admin_delegation(db, actor=people["primary"], delegation_id=row.id), 400)
    assert db.query(AuditLog).filter(AuditLog.action == "user.delegation_revoked").one().target_id == people["registrar"].email


def test_the_hourly_job_ends_only_what_is_due(db, people):
    due, running = _grant(db, people), _grant(db, people, to="auditor")
    due.expires_at = _in(minutes=-5)
    db.flush()
    assert delegation.expire_due_delegations(db) == 1
    db.flush()
    assert due.revoked_at is not None and running.revoked_at is None
    assert delegation.expire_due_delegations(db) == 0
