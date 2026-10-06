"""
T07 — Tamper-evident append-only audit log chain.

Every AuditLog row participates in an HMAC-SHA-256 chain that covers:
  - the previous entry's chain hash (GENESIS for the first entry)
  - action
  - target_type
  - target_id
  - actor_user_id
  - actor_role
  - the creation timestamp (ISO-8601, UTC, microsecond precision)
  - the canonical JSON of metadata

Including actor, role, and timestamp in the chain means that any hidden rewrite
of who did what and when is detectable by re-running verify_audit_chain().

The chain writer acquires an advisory lock (PostgreSQL) or a module-level mutex
(SQLite / in-memory) so that concurrent writes never interleave and produce
orphaned chain nodes.

SECURITY constraints:
  - Never call this from within a bare db.commit() context that bypasses flush.
  - Application DB credentials must NOT have UPDATE/DELETE on audit_logs.
  - verify_audit_chain() is the integrity oracle; expose it only to super_admin.
"""
from __future__ import annotations

import hashlib
import json
import threading
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.logs import AuditLog

# Module-level fallback lock used when the DB is SQLite / in-memory and
# advisory locks are unavailable.
_chain_lock = threading.Lock()


def _iso_utc(dt: datetime) -> str:
    """Return a stable ISO-8601 UTC string with microsecond precision."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def _compute_chain_hash(
    prev_hash: str | None,
    action: str,
    target_type: str,
    target_id: str | None,
    actor_user_id: str | None,
    actor_role: str | None,
    created_at_iso: str,
    metadata_json: str,
    use_hmac: bool = True,
) -> str:
    """T07 — HMAC-SHA-256 chain hash over all evidential audit fields.

    The separator is the NUL byte (``\\x00``) which cannot appear in any of the
    string values, making the concatenation unambiguous.
    """
    fields = [
        prev_hash or "GENESIS",
        action,
        target_type,
        target_id or "",
        actor_user_id or "",
        actor_role or "",
        created_at_iso,
        metadata_json,
    ]
    content = "\x00".join(fields).encode()
    if use_hmac:
        key = settings.AUDIT_HMAC_KEY.encode()
        import hmac
        return hmac.new(key, content, hashlib.sha256).hexdigest()
    return hashlib.sha256(content).hexdigest()


def write_audit_log(
    db: Session,
    action: str,
    target_type: str,
    target_id: str | None,
    actor_user_id: UUID | None,
    actor_role: str | None,
    metadata: dict | None = None,
) -> None:
    """Append an audit entry to the tamper-evident chain.

    Acquires an advisory lock (PostgreSQL) or a thread-level mutex (others)
    before reading the last entry so that concurrent callers never observe
    different predecessors and produce a split chain.
    """
    metadata_json = json.dumps(metadata or {}, sort_keys=True, separators=(",", ":"))
    # Tag delegated actions from the actor's live delegation (no request-local state —
    # FastAPI sync Depends/endpoints hop threads and drop contextvars/session.info).
    if actor_user_id is not None:
        try:
            from app.models.user import User
            from app.services.user_access import get_active_delegation

            actor = db.get(User, actor_user_id)
            delegation = get_active_delegation(db, actor) if actor else None
            if delegation:
                merged = dict(metadata or {})
                merged["acting_as_delegate_of"] = str(delegation.grantor_user_id)
                merged["delegation_id"] = str(delegation.id)
                metadata_json = json.dumps(merged, sort_keys=True, separators=(",", ":"))
        except Exception:
            pass
    created_at = datetime.now(timezone.utc)
    created_at_iso = _iso_utc(created_at)
    actor_id_str = str(actor_user_id) if actor_user_id else None

    is_postgres = False
    if hasattr(db, "get_bind"):
        try:
            bind = db.get_bind()
            if bind and bind.dialect.name == "postgresql":
                is_postgres = True
        except Exception as e:
            import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
            pass

    if is_postgres:
        from sqlalchemy import text
        # Advisory lock scoped to this transaction; auto-released on commit/rollback.
        db.execute(text("SELECT pg_advisory_xact_lock(734982105)"))
        db.flush()
    else:
        _chain_lock.acquire()

    try:
        last = db.query(AuditLog).order_by(AuditLog.id.desc()).first()
        prev_hash = last.chain_hash if last else None

        chain_hash = _compute_chain_hash(
            prev_hash=prev_hash,
            action=action,
            target_type=target_type,
            target_id=target_id,
            actor_user_id=actor_id_str,
            actor_role=actor_role,
            created_at_iso=created_at_iso,
            metadata_json=metadata_json,
        )

        row = AuditLog(
            action=action,
            target_type=target_type,
            target_id=target_id,
            actor_user_id=actor_user_id,
            actor_role=actor_role,
            metadata_json=metadata_json,
            chain_hash=chain_hash,
            # Store the canonical timestamp used in the chain so verify_audit_chain
            # can reproduce the hash without relying on DB-stored created_at precision.
            created_at=created_at.replace(tzinfo=None),  # naive UTC — matches DB convention
        )
        db.add(row)
    finally:
        if not is_postgres:
            _chain_lock.release()


# ─── Integrity verification ───────────────────────────────────────────────────

class AuditChainViolation(Exception):
    """Raised when verify_audit_chain detects a broken or tampered entry."""


def verify_audit_chain(db: Session, *, batch_size: int = 500) -> dict:
    """T07 — Re-compute and verify the entire audit chain in batched reads.

    Returns a dict with:
        ok (bool): True when the chain is intact.
        entries_checked (int): total entries examined.
        first_violation_id (int | None): id of the first tampered entry, or None.
        message (str): human-readable summary.

    This function is intentionally read-only and never raises (catches all
    exceptions and records them in the result).  Call it from a super-admin
    endpoint only.
    """
    prev_hash: str | None = None
    entries_checked = 0
    offset = 0

    try:
        while True:
            batch = (
                db.query(AuditLog)
                .order_by(AuditLog.id.asc())
                .offset(offset)
                .limit(batch_size)
                .all()
            )
            if not batch:
                break

            for entry in batch:
                entries_checked += 1
                # Reproduce the timestamp string the writer used.
                ts = entry.created_at
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=timezone.utc)
                created_at_iso = _iso_utc(ts)

                actor_id_str = str(entry.actor_user_id) if entry.actor_user_id else None
                expected_hash = _compute_chain_hash(
                    prev_hash=prev_hash,
                    action=entry.action,
                    target_type=entry.target_type,
                    target_id=entry.target_id,
                    actor_user_id=actor_id_str,
                    actor_role=entry.actor_role,
                    created_at_iso=created_at_iso,
                    metadata_json=entry.metadata_json or "{}",
                    use_hmac=True,
                )

                if entry.chain_hash != expected_hash:
                    legacy_hash = _compute_chain_hash(
                        prev_hash=prev_hash,
                        action=entry.action,
                        target_type=entry.target_type,
                        target_id=entry.target_id,
                        actor_user_id=actor_id_str,
                        actor_role=entry.actor_role,
                        created_at_iso=created_at_iso,
                        metadata_json=entry.metadata_json or "{}",
                        use_hmac=False,
                    )
                    if entry.chain_hash != legacy_hash:
                        return {
                            "ok": False,
                            "entries_checked": entries_checked,
                            "first_violation_id": entry.id,
                            "message": (
                                f"Chain integrity violation at audit_log id={entry.id}. "
                                "The stored hash does not match the recomputed hash. "
                                "This entry or a preceding one may have been tampered with."
                            ),
                        }

                prev_hash = entry.chain_hash

            offset += batch_size

    except Exception as exc:  # pragma: no cover
        return {
            "ok": False,
            "entries_checked": entries_checked,
            "first_violation_id": None,
            "message": f"Chain verification failed with unexpected error: {exc}",
        }

    return {
        "ok": True,
        "entries_checked": entries_checked,
        "first_violation_id": None,
        "message": (
            f"Audit chain verified. {entries_checked} entries examined. No tampering detected."
        ),
    }
