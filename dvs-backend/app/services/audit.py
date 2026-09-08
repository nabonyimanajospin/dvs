import hashlib
import json
from uuid import UUID

from sqlalchemy.orm import Session
from sqlalchemy import text

from app.models.logs import AuditLog


def _compute_chain_hash(prev_hash: str | None, action: str, target_id: str | None, metadata: str | None) -> str:
    """Compute hash of current entry chained with previous hash."""
    content = f"{prev_hash or 'GENESIS'}|{action}|{target_id or ''}|{metadata or ''}"
    return hashlib.sha256(content.encode()).hexdigest()


def write_audit_log(
    db: Session,
    action: str,
    target_type: str,
    target_id: str | None,
    actor_user_id: UUID | None,
    actor_role: str | None,
    metadata: dict | None = None,
) -> None:
    metadata_json = json.dumps(metadata or {})

    if isinstance(db, Session):
        if db.get_bind().dialect.name == "postgresql":
            # One chain writer per transaction, including an initially empty table.
            db.execute(text("SELECT pg_advisory_xact_lock(734982105)"))
        # SessionLocal disables autoflush; earlier entries in a bulk operation
        # must be visible before choosing this entry's predecessor.
        db.flush()

    # Order by autoincrement id (integer) — safe for sequential chaining
    last = db.query(AuditLog).order_by(AuditLog.id.desc()).first()
    prev_hash = last.chain_hash if last else None

    chain_hash = _compute_chain_hash(prev_hash, action, target_id, metadata_json)

    row = AuditLog(
        action=action,
        target_type=target_type,
        target_id=target_id,
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        metadata_json=metadata_json,
        chain_hash=chain_hash,
    )
    db.add(row)
