"""The Verifications cards must add up to the total, whatever outcomes are in the log."""
from app.api.v1.endpoints.documents import summarize_verification_outcomes


def test_every_outcome_is_counted_so_the_cards_add_up_to_the_total():
    counts = {"VERIFIED": 105, "VALID": 2, "REVOKED": 8, "TAMPERED": 34, "DISPUTED": 13, "EXPIRED": 3, "STORAGE_UNAVAILABLE": 1}
    summary = summarize_verification_outcomes(counts)
    assert summary["total"] == 166
    assert summary["verified"] == 107, "the older 'VALID' label counts as verified"
    assert (summary["revoked"], summary["tampered"], summary["disputed"], summary["expired"], summary["not_found"]) == (8, 34, 13, 3, 0)
    assert summary["other"] == 1
    parts = ("verified", "not_found", "revoked", "tampered", "disputed", "expired", "other")
    assert sum(summary[key] for key in parts) == summary["total"]


def test_an_empty_log_is_all_zero():
    summary = summarize_verification_outcomes({})
    assert summary["total"] == 0 and all(value == 0 for value in summary.values())


def test_the_report_counts_only_issued_documents_and_reports_waiting_ones_separately(db):
    """The Reports page must agree with the Usage page: a submission waiting for approval is not an issued document."""
    import uuid
    from datetime import datetime, timezone
    from types import SimpleNamespace

    from app.api.v1.endpoints.documents import institution_report_summary
    from app.models.document import Document
    from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
    from app.models.institution import Institution
    from app.models.user import User

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    inst = Institution(name="Report University", code=f"RU{uuid.uuid4().hex[:4].upper()}", official_email="r@report.test",
                       status=InstitutionStatus.approved, terms_agreed_at=now)
    db.add(inst)
    db.flush()
    admin = User(email=f"a-{uuid.uuid4().hex[:6]}@report.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=now)
    db.add(admin)
    db.flush()
    for department, status in [("Technology", DocumentStatus.active), ("Technology", DocumentStatus.active),
                               ("Business", DocumentStatus.revoked), ("Business", DocumentStatus.pending_approval)]:
        db.add(Document(public_document_id=f"RU-{uuid.uuid4().hex[:10]}", institution_id=inst.id, holder_name="Holder",
                        document_type="CRT", department=department, issue_year=2026, status=status, qr_code_path="p",
                        created_by=admin.id, created_at=now))
    db.flush()

    request = SimpleNamespace(state=SimpleNamespace(request_id="t"))
    issued = institution_report_summary(request=request, date_from=None, date_to=None, db=db, actor=admin)["data"]["issued"]
    assert issued["total"] == 3, "the waiting submission is not counted as issued"
    assert issued["waiting_approval"] == 1
    assert issued["by_department"] == {"Technology": 2, "Business": 1}
    assert issued["by_type"] == {"CRT": 3}
    assert issued["by_status"]["pending_approval"] == 1, "it is still visible by status"
