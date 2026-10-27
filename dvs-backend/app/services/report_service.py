"""The issuance and verification figures an institution sees in its reports, from one place.

The reports screen, the downloadable files and the scheduled emails all call `compute_report_summary`, so they can
never disagree with each other.
"""
from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import utc_today
from app.models.document import Document
from app.models.enums import DocumentStatus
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
    documents = db.query(Document).filter(
        Document.institution_id == institution_id,
        Document.deleted_at.is_(None),
        Document.created_at >= start,
        Document.created_at < end,
    )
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
        VerificationLog.institution_id == institution_id,
        VerificationLog.checked_at >= start,
        VerificationLog.checked_at < end,
    )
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
