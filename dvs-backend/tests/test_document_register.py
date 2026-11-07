"""The daily register check catches a document signed outside DDVS, even by someone holding the signing key."""
import hashlib
import uuid
from datetime import datetime

from app.core.config import settings
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.outbox import EmailOutbox
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.document_register import check_document_register, issuance_metadata

NOW = datetime(2026, 11, 7, 9, 0)


def _institution_and_admin(db):
    inst = Institution(
        name="Register University", code=f"RU{uuid.uuid4().hex[:4].upper()}", official_email="ru@register.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@register.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(admin)
    db.flush()
    return inst, admin


def _document(db, inst, admin, signature):
    public_id = f"RU-{uuid.uuid4().hex[:8]}"
    db.add(Document(
        public_document_id=public_id, institution_id=inst.id, holder_name="Bea Student", document_type="DEG",
        department="Science", issue_year=2026, status=DocumentStatus.active, qr_code_path="qr.png",
        created_by=admin.id, signature=signature, stamped_pdf_key="stamped/x.pdf",
    ))
    db.flush()
    return public_id


def _issuance(db, admin, public_id, action="document.create", **metadata):
    write_audit_log(db, action=action, target_type="document", target_id=public_id, actor_user_id=admin.id,
                    actor_role="institution_admin", metadata=metadata)
    db.flush()


def _problems_about(outcome, public_id):
    return [p for p in outcome["problems"] if public_id in p]


def _alerts(db):
    return db.query(EmailOutbox).filter(EmailOutbox.recipient == settings.SUPER_ADMIN_EMAIL.lower()).all()


def test_a_document_issued_through_ddvs_is_accounted_for(db):
    inst, admin = _institution_and_admin(db)
    public_id = _document(db, inst, admin, "signature-a")
    _issuance(db, admin, public_id, status="active", **issuance_metadata("signature-a"))

    assert _problems_about(check_document_register(db), public_id) == []


def test_a_signed_document_with_no_issuance_entry_is_reported_and_alerted(db):
    inst, admin = _institution_and_admin(db)
    public_id = _document(db, inst, admin, "signature-from-a-stolen-key")
    alerts_before = len(_alerts(db))

    outcome = check_document_register(db)

    assert not outcome["ok"]
    assert any("no issuance entry" in p for p in _problems_about(outcome, public_id))
    assert len(_alerts(db)) == alerts_before + 1


def test_a_document_re_signed_after_issue_is_reported(db):
    inst, admin = _institution_and_admin(db)
    public_id = _document(db, inst, admin, "signature-original")
    _issuance(db, admin, public_id, status="active", **issuance_metadata("signature-original"))
    db.query(Document).filter(Document.public_document_id == public_id).update({"signature": "signature-forged"})
    db.flush()

    problems = _problems_about(check_document_register(db), public_id)
    assert any("differs from the one recorded" in p for p in problems)


def test_signing_a_waiting_submission_directly_in_the_database_is_reported(db):
    inst, admin = _institution_and_admin(db)
    public_id = _document(db, inst, admin, "signature-without-approval")
    _issuance(db, admin, public_id, status="pending_approval")  # submitted, but never approved through DDVS

    assert any("no issuance entry" in p for p in _problems_about(check_document_register(db), public_id))


def test_an_approval_recorded_before_fingerprints_existed_counts_as_issued(db):
    inst, admin = _institution_and_admin(db)
    public_id = _document(db, inst, admin, "signature-older")
    _issuance(db, admin, public_id, status="pending_approval")
    _issuance(db, admin, public_id, action="document.approve", institution_id=str(inst.id))

    assert _problems_about(check_document_register(db), public_id) == []


def test_issuance_metadata_is_the_signature_fingerprint_or_nothing():
    assert issuance_metadata(None) == {}
    assert issuance_metadata("x") == {"signature_sha256": hashlib.sha256(b"x").hexdigest()}
