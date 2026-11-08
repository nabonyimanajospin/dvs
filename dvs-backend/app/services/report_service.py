"""The issuance and verification figures in reports, from one place.

An institution's reports screen, its downloadable files and the scheduled emails call `compute_report_summary`; the
platform administrator's report calls `compute_platform_report_summary`. Both are built by the same code, so the
figures can never disagree with each other.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import utc_today
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus
from app.models.institution import Institution
from app.models.logs import VerificationLog

WARNING_OUTCOMES = ("TAMPERED", "REVOKED", "KEY_REVOKED", "ISSUER_SUSPENDED")


def last_days(days: int) -> tuple[datetime, datetime]:
    """[start, end) covering the last `days` whole days including today."""
    today = utc_today()
    return (
        datetime.combine(today - timedelta(days=days - 1), datetime.min.time()),
        datetime.combine(today + timedelta(days=1), datetime.min.time()),
    )


def previous_days(days: int) -> tuple[datetime, datetime]:
    """[start, end) covering the `days` whole days that ended yesterday (what a scheduled report covers)."""
    today = utc_today()
    return (
        datetime.combine(today - timedelta(days=days), datetime.min.time()),
        datetime.combine(today, datetime.min.time()),
    )


def compute_report_summary(db: Session, institution_id: UUID, start: datetime, end: datetime) -> dict:
    """Issuance and verification numbers for one institution over [start, end)."""
    return _compute_summary(db, start, end, institution_id)


def compute_platform_report_summary(db: Session, start: datetime, end: datetime) -> dict:
    """The same numbers across every institution, plus how many institutions there are and what each one did."""
    summary = _compute_summary(db, start, end, None)
    by_status = {
        (status.value if hasattr(status, "value") else str(status)): count
        for status, count in db.query(Institution.status, func.count(Institution.id)).group_by(Institution.status).all()
    }
    new_applications = db.query(func.count(Institution.id)).filter(
        Institution.created_at >= start, Institution.created_at < end,
    ).scalar() or 0

    issued = dict(
        db.query(Document.institution_id, func.count(Document.id)).filter(
            Document.deleted_at.is_(None),
            Document.status != DocumentStatus.pending_approval,
            Document.created_at >= start,
            Document.created_at < end,
        ).group_by(Document.institution_id).all()
    )
    checks = db.query(VerificationLog.institution_id, VerificationLog.outcome, func.count(VerificationLog.id)).filter(
        VerificationLog.institution_id.isnot(None),
        VerificationLog.checked_at >= start,
        VerificationLog.checked_at < end,
    ).group_by(VerificationLog.institution_id, VerificationLog.outcome).all()
    checked: dict = {}
    warned: dict = {}
    for institution_id, outcome, count in checks:
        checked[institution_id] = checked.get(institution_id, 0) + count
        if outcome in WARNING_OUTCOMES:
            warned[institution_id] = warned.get(institution_id, 0) + count

    activity = []
    applicants = (InstitutionStatus.pending, InstitutionStatus.needs_info)  # not issuing yet, and not public
    for institution in db.query(Institution).filter(Institution.status.notin_(applicants)).all():
        activity.append({
            "name": institution.name,
            "code": institution.code,
            "status": institution.status.value if hasattr(institution.status, "value") else str(institution.status),
            "issued": issued.get(institution.id, 0),
            "checks": checked.get(institution.id, 0),
            "warnings": warned.get(institution.id, 0),
        })
    activity.sort(key=lambda row: (-row["issued"], -row["checks"], row["name"].lower()))
    summary["institutions"] = {
        "by_status": by_status,
        "total": sum(by_status.values()),
        "new_applications": new_applications,
        "activity": activity,
    }
    return summary


def _compute_summary(db: Session, start: datetime, end: datetime, institution_id: UUID | None) -> dict:
    """One institution's numbers, or (``institution_id`` None) the whole platform's."""
    documents = db.query(Document).filter(
        Document.deleted_at.is_(None),
        Document.created_at >= start,
        Document.created_at < end,
    )
    if institution_id is not None:
        documents = documents.filter(Document.institution_id == institution_id)
    # "Issued" means issued: a submission waiting for approval has no stamp yet and is reported separately.
    issued_docs = documents.filter(Document.status != DocumentStatus.pending_approval)
    by_type = dict(
        issued_docs.with_entities(Document.document_type, func.count(Document.id)).group_by(Document.document_type).all()
    )
    by_department = dict(
        issued_docs.with_entities(Document.department, func.count(Document.id)).group_by(Document.department).all()
    )
    waiting_approval = documents.filter(Document.status == DocumentStatus.pending_approval).count()
    by_status = {
        (status.value if hasattr(status, "value") else str(status)): count
        for status, count in documents.with_entities(Document.status, func.count(Document.id)).group_by(Document.status).all()
    }
    issued_by_day = [
        {"day": str(day), "count": count}
        for day, count in issued_docs.with_entities(func.date(Document.created_at), func.count(Document.id))
        .group_by(func.date(Document.created_at))
        .order_by(func.date(Document.created_at))
        .all()
    ]

    checks = db.query(VerificationLog).filter(
        VerificationLog.checked_at >= start,
        VerificationLog.checked_at < end,
    )
    if institution_id is not None:
        checks = checks.filter(VerificationLog.institution_id == institution_id)
    by_outcome = dict(
        checks.with_entities(VerificationLog.outcome, func.count(VerificationLog.id)).group_by(VerificationLog.outcome).all()
    )
    checks_by_day = [
        {"day": str(day), "count": count}
        for day, count in checks.with_entities(func.date(VerificationLog.checked_at), func.count(VerificationLog.id))
        .group_by(func.date(VerificationLog.checked_at))
        .order_by(func.date(VerificationLog.checked_at))
        .all()
    ]
    return {
        "period": {"from": start.date().isoformat(), "to": (end - timedelta(days=1)).date().isoformat()},
        "issued": {
            "total": sum(by_type.values()),
            "by_type": by_type,
            "by_department": dict(sorted(by_department.items(), key=lambda item: -item[1])),
            "by_status": by_status,
            "waiting_approval": waiting_approval,
            "by_day": issued_by_day,
        },
        "verifications": {
            "total": sum(by_outcome.values()),
            "by_outcome": by_outcome,
            "by_day": checks_by_day,
            "warnings": {key: by_outcome.get(key, 0) for key in WARNING_OUTCOMES},
        },
    }
