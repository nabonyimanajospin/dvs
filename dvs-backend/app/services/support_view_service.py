"""Inspect institution state without creating a staff session or changing its data."""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.models.billing import InstitutionSubscription
from app.models.document import Document
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.trial_service import check_issuance_permitted


def _iso(value):
    return value.replace(tzinfo=timezone.utc).isoformat() if value else None


def build_support_view(db: Session, institution_id: UUID, *, actor: User, reason: str):
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(404, "Institution not found")
    sub = (db.query(InstitutionSubscription).options(joinedload(InstitutionSubscription.plan))
           .filter(InstitutionSubscription.institution_id == institution_id).first())
    counts = db.query(Document.status, func.count(Document.id)).filter(
        Document.institution_id == institution_id,
        Document.deleted_at.is_(None),
    ).group_by(Document.status).all()
    documents = db.query(Document).filter(
        Document.institution_id == institution_id,
        Document.deleted_at.is_(None),
    ).order_by(
        Document.created_at.desc(), Document.id.desc()
    ).limit(10).all()
    blockers = []
    if inst.status != InstitutionStatus.approved:
        blockers.append(f"Institution is {inst.status.value}.")
    if not inst.terms_agreed_at:
        blockers.append("The institution administrator has not accepted the terms.")
    # The existing trial helper may update billing_status while checking it. A
    # detached value object prevents diagnostics from persisting that mutation.
    from types import SimpleNamespace
    trial = SimpleNamespace(**{
        key: getattr(inst, key) for key in (
            "trial_paused", "billing_status", "docs_issued_count", "trial_doc_quota", "trial_end_date", "trial_start_date"
        )
    })
    try:
        check_issuance_permitted(trial)
    except HTTPException as exc:
        blockers.append(exc.detail.get("message", "Trial access is restricted.") if isinstance(exc.detail, dict) else str(exc.detail))
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if sub:
        if sub.status.value != "active":
            blockers.append(f"Subscription is {sub.status.value}.")
        end = sub.comp_end_date if sub.is_comped else sub.current_period_end
        if end and end.replace(tzinfo=None) <= now:
            blockers.append("The subscription access period has ended.")
    data = {
        "institution_id": str(inst.id), "institution_name": inst.name,
        "read_only": True, "captured_at": _iso(now), "blockers": blockers,
        "settings": {key: getattr(inst, key) for key in (
            "holder_label", "has_students", "has_courses", "has_grades", "default_evidence_type", "allow_public_pdf"
        )},
        "billing": {
            "status": inst.billing_status, "payment_status": inst.paid_status,
            "selected_tier": inst.selected_tier, "plan": sub.plan.name if sub and sub.plan else None,
            "is_comped": sub.is_comped if sub else False,
            "period_end": _iso(sub.current_period_end) if sub else None,
            "comp_end": _iso(sub.comp_end_date) if sub else None,
            "trial_end": _iso(inst.trial_end_date), "trial_paused": inst.trial_paused,
            "documents_issued": inst.docs_issued_count, "trial_quota": inst.trial_doc_quota,
        },
        "document_counts": {status.value: count for status, count in counts},
        "recent_documents": [{"id": doc.public_document_id, "holder_name": doc.holder_name,
                              "status": doc.status.value, "created_at": _iso(doc.created_at)} for doc in documents],
    }
    write_audit_log(db, action="admin.support_view_opened", target_type="institution", target_id=str(inst.id),
                    actor_user_id=actor.id, actor_role=actor.role.value, metadata={"reason": reason, "read_only": True})
    db.commit()
    return data
