"""Move documents whose end date has passed to the expired state.

A document used to become expired only when somebody happened to verify it, so until then the dashboards, the
exports, the holder's portal and the QR image all kept treating it as active. This runs on a schedule instead.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.enums import DocumentStatus
from app.services.audit import write_audit_log
from app.services.stats_cache import invalidate_institution_stats
from app.services.verify_cache import invalidate_verify_cache

logger = logging.getLogger(__name__)

BATCH_SIZE = 500
MAX_BATCHES = 200  # a hard ceiling (100,000 documents per run) so a fault can never turn this into an endless loop


def expire_due_documents(db: Session) -> int:
    """Expire every active document past its end date. Returns how many were changed.

    Only ``active`` documents move: a revoked or disputed credential keeps the status that says why it is not
    valid, and a pending one was never issued. Safe to run repeatedly and from several workers at once.
    """
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    total = 0
    for _batch in range(MAX_BATCHES):
        rows = list(
            db.query(Document)
            .filter(
                Document.status == DocumentStatus.active,
                Document.deleted_at.is_(None),
                Document.expires_at.is_not(None),
                Document.expires_at <= now,
            )
            .order_by(Document.expires_at.asc())
            .limit(BATCH_SIZE)
            .with_for_update(skip_locked=True)
            .all()
        )
        if not rows:
            break
        institutions = set()
        for row in rows:
            row.status = DocumentStatus.expired
            row.last_modified_at = now
            write_audit_log(
                db,
                action="document.expired",
                target_type="document",
                target_id=row.public_document_id,
                actor_user_id=None,
                actor_role="system",
                metadata={"institution_id": str(row.institution_id), "expires_at": row.expires_at.isoformat()},
            )
            institutions.add(row.institution_id)
        db.commit()
        for row in rows:
            invalidate_verify_cache(row.public_document_id)
        for institution_id in institutions:
            invalidate_institution_stats(str(institution_id))
        total += len(rows)
    if total:
        logger.info("Expired %d document(s) past their end date", total)
    return total
