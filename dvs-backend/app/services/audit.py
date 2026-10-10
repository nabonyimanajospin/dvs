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
from collections import Counter
from collections.abc import Sequence
from datetime import datetime, timezone
from enum import IntEnum
from typing import Any, Protocol
from uuid import UUID

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.logs import AuditLog


class ChainEra(IntEnum):
    """Historical writer strength (monotonic forward in a healthy chain)."""

    PIPE = 0
    UNKEYED_NUL = 1
    LEGACY_HMAC = 2
    CURRENT_HMAC = 3


ERA_COVERAGE_KEYS: dict[ChainEra, str] = {
    ChainEra.PIPE: "pipe_integrity_only",
    ChainEra.UNKEYED_NUL: "unkeyed_nul_integrity_only",
    ChainEra.LEGACY_HMAC: "legacy_hmac_integrity_only",
    ChainEra.CURRENT_HMAC: "current_protected",
}


class _AuditEntryLike(Protocol):
    id: int
    action: str
    target_type: str
    target_id: str | None
    actor_user_id: UUID | None
    actor_role: str | None
    metadata_json: str | None
    created_at: datetime
    chain_hash: str | None

# Module-level fallback lock used when the DB is SQLite / in-memory and
# advisory locks are unavailable.
_chain_lock = threading.Lock()


def _iso_utc(dt: datetime) -> str:
    """Return a stable ISO-8601 UTC string with microsecond precision."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat()


def _verify_hmac_key_bytes() -> list[bytes]:
    """HMAC keys tried during verify only (current + optional retired keys)."""
    keys: list[bytes] = []
    seen: set[bytes] = set()
    for raw in (settings.AUDIT_HMAC_KEY,):
        blob = raw.encode()
        if blob not in seen:
            keys.append(blob)
            seen.add(blob)
    legacy = (settings.AUDIT_HMAC_LEGACY_KEYS or "").strip()
    if legacy:
        for part in legacy.split(","):
            piece = part.strip()
            if not piece:
                continue
            blob = piece.encode()
            if blob not in seen:
                keys.append(blob)
                seen.add(blob)
    return keys


def _compute_pipe_era_hash(
    prev_hash: str | None,
    action: str,
    target_id: str | None,
    metadata_json: str | None,
) -> str:
    """Pre-2026-09-11 writer: SHA-256 over pipe-separated fields (verify-only)."""
    meta = metadata_json if metadata_json is not None else ""
    content = f"{prev_hash or 'GENESIS'}|{action}|{target_id or ''}|{meta}"
    return hashlib.sha256(content.encode()).hexdigest()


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
    hmac_key: bytes | None = None,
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
        key = hmac_key if hmac_key is not None else settings.AUDIT_HMAC_KEY.encode()
        import hmac

        return hmac.new(key, content, hashlib.sha256).hexdigest()
    return hashlib.sha256(content).hexdigest()


def _classify_stored_hash(
    *,
    stored: str | None,
    prev_hash: str | None,
    action: str,
    target_type: str,
    target_id: str | None,
    actor_user_id: str | None,
    actor_role: str | None,
    created_at_iso: str,
    metadata_json: str,
) -> ChainEra | None:
    """Strongest writer era that explains the stored hash, or None if no formula matches."""
    if not stored:
        return None
    meta = metadata_json or "{}"
    if stored == _compute_chain_hash(
        prev_hash=prev_hash,
        action=action,
        target_type=target_type,
        target_id=target_id,
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        created_at_iso=created_at_iso,
        metadata_json=meta,
        use_hmac=True,
    ):
        return ChainEra.CURRENT_HMAC
    for key in _verify_hmac_key_bytes()[1:]:
        if stored == _compute_chain_hash(
            prev_hash=prev_hash,
            action=action,
            target_type=target_type,
            target_id=target_id,
            actor_user_id=actor_user_id,
            actor_role=actor_role,
            created_at_iso=created_at_iso,
            metadata_json=meta,
            use_hmac=True,
            hmac_key=key,
        ):
            return ChainEra.LEGACY_HMAC
    if stored == _compute_chain_hash(
        prev_hash=prev_hash,
        action=action,
        target_type=target_type,
        target_id=target_id,
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        created_at_iso=created_at_iso,
        metadata_json=meta,
        use_hmac=False,
    ):
        return ChainEra.UNKEYED_NUL
    if stored == _compute_pipe_era_hash(prev_hash, action, target_id, meta):
        return ChainEra.PIPE
    if meta != metadata_json and stored == _compute_pipe_era_hash(
        prev_hash, action, target_id, metadata_json
    ):
        return ChainEra.PIPE
    return None


def _empty_era_coverage() -> dict[str, int]:
    return {label: 0 for label in ERA_COVERAGE_KEYS.values()}


def _verify_chain_sequence(entries: Sequence[_AuditEntryLike]) -> dict[str, Any]:
    prev_hash: str | None = None
    era_floor = ChainEra.PIPE
    coverage: Counter[str] = Counter()
    entries_checked = 0

    for entry in entries:
        entries_checked += 1
        ts = entry.created_at
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        created_at_iso = _iso_utc(ts)
        actor_id_str = str(entry.actor_user_id) if entry.actor_user_id else None
        meta_norm = entry.metadata_json if entry.metadata_json is not None else "{}"

        matched = _classify_stored_hash(
            stored=entry.chain_hash,
            prev_hash=prev_hash,
            action=entry.action,
            target_type=entry.target_type,
            target_id=entry.target_id,
            actor_user_id=actor_id_str,
            actor_role=entry.actor_role,
            created_at_iso=created_at_iso,
            metadata_json=meta_norm,
        )
        if matched is None:
            return _verification_result(
                integrity_ok=False,
                protected_ok=False,
                entries_checked=entries_checked,
                era_coverage=coverage,
                first_violation_id=entry.id,
                violation_kind="hash_mismatch",
                message=(
                    f"Chain integrity violation at audit_log id={entry.id}. "
                    "The stored hash does not match any known writer formula."
                ),
            )
        if matched < era_floor:
            return _verification_result(
                integrity_ok=False,
                protected_ok=False,
                entries_checked=entries_checked,
                era_coverage=coverage,
                first_violation_id=entry.id,
                violation_kind="era_downgrade",
                message=(
                    f"Chain era downgrade at audit_log id={entry.id}. "
                    f"Row matches {ERA_COVERAGE_KEYS[matched]} but the chain already "
                    f"reached {ERA_COVERAGE_KEYS[era_floor]} — weaker hashes are not "
                    "allowed after a stronger era."
                ),
            )

        coverage[ERA_COVERAGE_KEYS[matched]] += 1
        if matched > era_floor:
            era_floor = matched
        prev_hash = entry.chain_hash

    era_coverage = _empty_era_coverage()
    era_coverage.update(dict(coverage))
    protected_ok = entries_checked > 0 and coverage.get(ERA_COVERAGE_KEYS[ChainEra.CURRENT_HMAC], 0) == entries_checked
    legacy_rows = entries_checked - coverage.get(ERA_COVERAGE_KEYS[ChainEra.CURRENT_HMAC], 0)
    if protected_ok:
        message = (
            f"Audit chain fully protected. {entries_checked} entries — all current HMAC."
        )
    elif legacy_rows:
        message = (
            f"Chain integrity holds for {entries_checked} entries, but {legacy_rows} "
            "row(s) are legacy integrity-only (forgeable without the audit HMAC key). "
            f"Coverage: {era_coverage}."
        )
    else:
        message = f"Audit chain verified. {entries_checked} entries examined."

    return _verification_result(
        integrity_ok=True,
        protected_ok=protected_ok,
        entries_checked=entries_checked,
        era_coverage=era_coverage,
        first_violation_id=None,
        violation_kind=None,
        message=message,
    )


def _verification_result(
    *,
    integrity_ok: bool,
    protected_ok: bool,
    entries_checked: int,
    era_coverage: Counter[str] | dict[str, int],
    first_violation_id: int | None,
    violation_kind: str | None,
    message: str,
) -> dict[str, Any]:
    era_cov = _empty_era_coverage()
    era_cov.update(dict(era_coverage))
    return {
        "integrity_ok": integrity_ok,
        "protected_ok": protected_ok,
        # ok is true only when every row is current-era HMAC (not legacy / forgeable).
        "ok": integrity_ok and protected_ok,
        "entries_checked": entries_checked,
        "era_coverage": era_cov,
        "first_violation_id": first_violation_id,
        "violation_kind": violation_kind,
        "message": message,
    }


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
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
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


def verify_audit_chain(db: Session, *, batch_size: int = 500) -> dict[str, Any]:
    """Re-compute and verify the audit chain (read-only).

    ``integrity_ok`` — hash chain consistent (including legacy writer formulas).
    ``protected_ok`` — every row uses the current ``AUDIT_HMAC_KEY`` writer.
    ``ok`` — both integrity and full HMAC protection (false when legacy rows exist).
    ``era_coverage`` — per-era row counts (protected vs integrity-only).
    """
    try:
        entries: list[AuditLog] = []
        offset = 0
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
            entries.extend(batch)
            offset += batch_size
        return _verify_chain_sequence(entries)
    except Exception as exc:  # pragma: no cover
        return _verification_result(
            integrity_ok=False,
            protected_ok=False,
            entries_checked=0,
            era_coverage=_empty_era_coverage(),
            first_violation_id=None,
            violation_kind="error",
            message=f"Chain verification failed with unexpected error: {exc}",
        )
