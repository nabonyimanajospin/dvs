"""What the platform administrator can do to an institution, step by step, against the real database."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.core.security import verify_password
from app.models.billing import InstitutionSubscription
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services import admin_service as admin
from app.services.billing_service import seed_subscription_plans

CHECKED = {"reg_num_verified": True, "phone_independently_verified": True, "web_presence_verified": True, "email_domain_verified": True}


@pytest.fixture
def boss(db):
    seed_subscription_plans(db)
    row = User(email="boss@ddvs.test", role=UserRole.super_admin, password_hash="x", is_active=True)
    db.add(row)
    db.flush()
    return row


@pytest.fixture
def make(db):
    def build(status=InstitutionStatus.pending, code="LIFE", **extra):
        row = Institution(name=f"{code} College", code=code, official_email=f"office@{code.lower()}.test", status=status, **extra)
        db.add(row)
        db.flush()
        return row

    return build


def _document(db, inst, by, **extra):
    row = Document(public_document_id=f"{inst.code}-DIP-2026-{uuid4().hex[:6]}", institution_id=inst.id, holder_name="Test Holder",
                   document_type="DIP", department="Computing", qr_code_path="", created_by=by.id, issue_year=2026, status=DocumentStatus.active, **extra)
    db.add(row)
    db.flush()
    return row


def _refused(status, call, *args, **kwargs):
    with pytest.raises(HTTPException) as refused:
        call(*args, **kwargs)
    assert refused.value.status_code == status


def _actions(db, inst_id):
    return [r.action for r in db.query(AuditLog).filter(AuditLog.target_id == str(inst_id)).order_by(AuditLog.created_at)]


def _emails(db, inst):
    return db.query(EmailOutbox).filter(EmailOutbox.recipient == inst.official_email).count()


def test_approval_gives_a_key_a_plan_and_the_first_administrator(db, boss, make):
    inst = make(pending_password_hash=admin.hash_password("Chosen-by-applicant-1"))
    admin.approve_institution(db, inst.id, boss, **CHECKED)

    assert inst.status == InstitutionStatus.approved and inst.pending_password_hash is None
    assert inst.signing_public_key_pem
    assert db.query(InstitutionSubscription).filter_by(institution_id=inst.id).count() == 1
    user = db.query(User).filter_by(email=inst.official_email).one()
    assert (user.role, user.is_primary_admin, user.institution_id) == (UserRole.institution_admin, True, inst.id)
    assert verify_password("Chosen-by-applicant-1", user.password_hash)
    assert "institution.approve" in _actions(db, inst.id) and _emails(db, inst) == 1
    _refused(400, admin.approve_institution, db, inst.id, boss, **CHECKED)


def test_an_unfinished_checklist_needs_a_written_reason(db, boss, make):
    inst = make()
    unfinished = {**CHECKED, "web_presence_verified": False}
    _refused(400, admin.approve_institution, db, inst.id, boss, **unfinished)
    _refused(400, admin.approve_institution, db, inst.id, boss, **unfinished, verification_notes="ok")
    assert inst.status == InstitutionStatus.pending
    admin.approve_institution(db, inst.id, boss, **unfinished, verification_notes=" Visited the campus. ")
    assert inst.verification_notes == "Visited the campus."


def test_approval_reuses_an_account_that_already_has_the_address(db, boss, make):
    inst = make(pending_password_hash=admin.hash_password("New-password-1"))
    db.add(User(email=inst.official_email, role=UserRole.auditor, password_hash="old", is_active=False, deleted_at=admin.datetime.now(timezone.utc)))
    db.flush()
    admin.approve_institution(db, inst.id, boss, **CHECKED)
    user = db.query(User).filter_by(email=inst.official_email).one()
    assert user.is_active and user.deleted_at is None and user.role == UserRole.institution_admin


def test_asking_for_more_information_then_approving(db, boss, make):
    inst = make()
    _refused(400, admin.request_more_info_institution, db, inst.id, boss, "  ")
    admin.request_more_info_institution(db, inst.id, boss, " Please send the registration number. ")
    assert (inst.status, inst.more_info_request_note) == (InstitutionStatus.needs_info, "Please send the registration number.")
    assert _emails(db, inst) == 1
    admin.approve_institution(db, inst.id, boss, **CHECKED)
    _refused(400, admin.request_more_info_institution, db, inst.id, boss, "Too late")


def test_rejection_removes_the_application_and_keeps_the_record_and_the_email(db, boss, make):
    inst = make()
    inst_id, address = inst.id, inst.official_email
    admin.reject_institution(db, inst_id, boss, "Not a school")
    assert db.query(Institution).filter_by(id=inst_id).count() == 0
    assert _actions(db, inst_id) == ["institution.reject"]
    assert db.query(EmailOutbox).filter_by(recipient=address).count() == 1
    _refused(400, admin.reject_institution, db, make(InstitutionStatus.approved, "APPR").id, boss)


def test_suspend_reactivate_archive_and_restore(db, boss, make):
    inst = make(InstitutionStatus.approved)
    _refused(400, admin.reactivate_institution, db, inst.id, boss)
    admin.suspend_institution(db, inst.id, boss)
    _refused(400, admin.suspend_institution, db, inst.id, boss)
    admin.reactivate_institution(db, inst.id, boss)
    assert inst.status == InstitutionStatus.approved and _emails(db, inst) == 2

    _refused(400, admin.archive_institution, db, inst.id, boss, "  ")
    admin.archive_institution(db, inst.id, boss, " The school closed. ")
    assert (inst.status, inst.archive_reason) == (InstitutionStatus.archived, "The school closed.")
    _refused(400, admin.archive_institution, db, inst.id, boss, "again")

    admin.restore_institution(db, inst.id, boss)
    assert inst.status == InstitutionStatus.suspended  # never straight back to approved
    _refused(400, admin.restore_institution, db, inst.id, boss)


def test_an_institution_with_documents_can_never_be_deleted(db, boss, make):
    inst = make(InstitutionStatus.suspended)
    document = _document(db, inst, boss)
    _refused(400, admin.delete_institution, db, inst.id, boss)
    assert db.query(Document).filter_by(id=document.id).count() == 1
    _refused(400, admin.delete_institution, db, make(InstitutionStatus.approved, "BUSY").id, boss)


def test_an_empty_suspended_institution_is_deleted_with_its_users(db, boss, make):
    inst = make(InstitutionStatus.suspended)
    db.add(User(email="staff@life.test", role=UserRole.registrar, password_hash="x", institution_id=inst.id))
    db.flush()
    inst_id = inst.id
    admin.delete_institution(db, inst_id, boss)
    assert db.query(Institution).filter_by(id=inst_id).count() == 0
    assert db.query(User).filter_by(email="staff@life.test").count() == 0
    assert _actions(db, inst_id) == ["institution.delete"]


def test_a_running_trial_is_extended_from_its_end_and_a_finished_one_from_today(db, boss, make):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    running = make(InstitutionStatus.approved, "RUN", trial_end_date=now + timedelta(days=5), billing_status="trial")
    ended = make(InstitutionStatus.approved, "END", trial_end_date=now - timedelta(days=5), billing_status="trial_expired")
    admin.extend_trial_days(db, running.id, boss, 10, "Asked by phone")
    admin.extend_trial_days(db, ended.id, boss, 10, "Asked by phone")
    assert abs(running.trial_end_date - (now + timedelta(days=15))) < timedelta(minutes=1)
    assert abs(ended.trial_end_date - (now + timedelta(days=10))) < timedelta(minutes=1)
    assert ended.billing_status == "trial"
    for days, reason in ((0, "x"), (366, "x"), (10, " ")):
        _refused(400, admin.extend_trial_days, db, running.id, boss, days, reason)


def test_new_staff_must_change_the_password_they_were_given(db, boss, make, monkeypatch):
    sent = []
    monkeypatch.setattr(admin, "send_new_user_welcome", lambda **mail: sent.append(mail))
    inst = make(InstitutionStatus.approved)
    user = admin.create_institution_user(db, inst.id, "New.Person@Life.test", "Temporary-1234", UserRole.registrar, boss)
    assert (user.email, user.must_change_password, user.is_primary_admin) == ("new.person@life.test", True, False)
    assert "Temporary-1234" not in "".join(r.metadata_json or "" for r in db.query(AuditLog).all())

    _refused(409, admin.create_institution_user, db, inst.id, "new.person@life.test", "Temporary-1234", UserRole.auditor, boss)
    _refused(400, admin.create_institution_user, db, inst.id, "x@life.test", "Temporary-1234", UserRole.super_admin, boss)
    _refused(400, admin.create_institution_user, db, make(code="WAIT").id, "y@life.test", "Temporary-1234", UserRole.auditor, boss)


def test_a_new_key_replaces_the_old_one_and_a_withdrawn_key_needs_a_reason(db, boss, make):
    inst = make()
    admin.approve_institution(db, inst.id, boss, **CHECKED)
    first = inst.signing_public_key_pem
    result = admin.rotate_institution_key(db, inst.id, boss, "Yearly change")
    assert result["status"] == "rotated" and result["signing_public_key_pem"] != first
    _refused(400, admin.revoke_institution_key, db, inst.id, boss, " ")
    assert admin.revoke_institution_key(db, inst.id, boss, "Key was copied")["status"] == "revoked"
    assert {"institution.rotate_key", "institution.revoke_key"} <= set(_actions(db, inst.id))
    _refused(400, admin.rotate_institution_key, db, make(code="NOTYET").id, boss)


def test_an_approved_institution_without_an_administrator_is_repaired_at_start(db, make):
    waiting = make(InstitutionStatus.approved, "FIXA", pending_password_hash="hash-a")
    known = make(InstitutionStatus.approved, "FIXB")
    db.add(User(email=known.official_email, role=UserRole.auditor, password_hash="kept", is_active=False))
    nothing = make(InstitutionStatus.approved, "FIXC")
    db.flush()

    admin._ensure_admin_users_for_approved_institutions(db)

    created = db.query(User).filter_by(email=waiting.official_email).one()
    assert (created.password_hash, created.institution_id, waiting.pending_password_hash) == ("hash-a", waiting.id, None)
    promoted = db.query(User).filter_by(email=known.official_email).one()
    assert (promoted.role, promoted.is_active, promoted.password_hash) == (UserRole.institution_admin, True, "kept")
    # Without a password chosen by the applicant, no account is invented.
    assert db.query(User).filter_by(email=nothing.official_email).count() == 0


@pytest.mark.parametrize("call", [
    lambda db, who: admin.approve_institution(db, uuid4(), who, **CHECKED),
    lambda db, who: admin.reject_institution(db, uuid4(), who),
    lambda db, who: admin.suspend_institution(db, uuid4(), who),
    lambda db, who: admin.reactivate_institution(db, uuid4(), who),
    lambda db, who: admin.archive_institution(db, uuid4(), who, "r"),
    lambda db, who: admin.restore_institution(db, uuid4(), who),
    lambda db, who: admin.delete_institution(db, uuid4(), who),
    lambda db, who: admin.extend_trial_days(db, uuid4(), who, 1, "r"),
    lambda db, who: admin.rotate_institution_key(db, uuid4(), who),
])
def test_an_unknown_institution_is_not_found(db, boss, call):
    _refused(404, call, db, boss)


def test_the_four_lists_hold_only_their_own_kind(db, make):
    rows = {status: make(status, f"L{i}") for i, status in enumerate(
        (InstitutionStatus.pending, InstitutionStatus.approved, InstitutionStatus.suspended, InstitutionStatus.archived))}
    for status, listing in ((InstitutionStatus.pending, admin.list_pending_institutions), (InstitutionStatus.approved, admin.list_approved_institutions),
                            (InstitutionStatus.suspended, admin.list_suspended_institutions), (InstitutionStatus.archived, admin.list_archived_institutions)):
        assert [r.id for r in listing(db)] == [rows[status].id]
