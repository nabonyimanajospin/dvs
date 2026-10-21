"""Daily check that the audit trail has not been quietly cut short or rewritten.

The audit log is a hash chain: each entry commits to the one before it, so changing the middle is detected by
``verify_audit_chain``. What a chain cannot show on its own is entries removed from the END: what is left still
verifies. So once a day this also records an "anchor" (how many entries there are and the newest entry's hash)
OUTSIDE the audit table, in the object store, and the next day checks that the log has only grown and still holds
the entry that was recorded. On a bucket with object lock the anchors cannot be changed afterwards either.

A problem is logged as an error and emailed to the platform administrator (through the outbox, so it is retried).
The "latest" anchor only moves forward after a clean check, so a problem keeps being reported until it is dealt with.
"""
from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from html import escape

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.logs import AuditLog
from app.services.audit import verify_audit_chain

logger = logging.getLogger(__name__)

ANCHOR_PREFIX = "audit-anchors"
LATEST_KEY = f"{ANCHOR_PREFIX}/latest.json"


def _load(store, key: str) -> dict | None:
    try:
        if not store.exists(key):
            return None
        return json.loads(store.read(key).decode("utf-8"))
    except Exception:
        logger.exception("Could not read the previous audit anchor (%s)", key)
        return None


def check_audit_chain_and_anchor(db: Session, *, store=None, now: datetime | None = None) -> dict:
    """Verify the chain, compare it with the last clean anchor, record a new anchor, and report any problem."""
    if store is None:
        from app.services.storage import storage

        store = storage()
    now = now or datetime.now(timezone.utc)

    verification = verify_audit_chain(db)
    entries = int(db.query(func.count(AuditLog.id)).scalar() or 0)
    newest = db.query(AuditLog).order_by(AuditLog.id.desc()).first()
    last_id = newest.id if newest else None
    last_hash = newest.chain_hash if newest else None

    problems: list[str] = []
    if not verification.get("integrity_ok"):
        problems.append(f"The audit chain no longer verifies: {verification.get('message')}")

    previous = _load(store, LATEST_KEY)
    if previous:
        if entries < int(previous.get("entries", 0)):
            problems.append(
                f"The audit log has {entries} entries but had {previous['entries']} at the last check "
                f"({previous.get('checked_at')}): entries were removed."
            )
        else:
            noted = db.get(AuditLog, previous.get("last_id")) if previous.get("last_id") is not None else None
            if previous.get("last_id") is not None and (noted is None or noted.chain_hash != previous.get("last_hash")):
                problems.append(
                    f"The audit entry recorded at the last check (number {previous['last_id']}, "
                    f"{previous.get('checked_at')}) has been changed or removed."
                )

    anchor = {
        "checked_at": now.isoformat(),
        "entries": entries,
        "last_id": last_id,
        "last_hash": last_hash,
        "chain_ok": bool(verification.get("integrity_ok")),
        "problems": problems,
    }
    payload = json.dumps(anchor, sort_keys=True).encode("utf-8")
    store.save(f"{ANCHOR_PREFIX}/{now:%Y-%m-%d}.json", payload)
    if not problems:
        store.save(LATEST_KEY, payload)  # only a clean check moves the reference point forward
    else:
        logger.error("AUDIT TRAIL PROBLEM: %s", " | ".join(problems))
        _alert(db, problems)

    return {"ok": not problems, "problems": problems, "entries": entries, "last_id": last_id}


def _alert(db: Session, problems: list[str]) -> None:
    from app.services.outbox_service import queue_transactional_email

    items = "".join(f"<li>{escape(p)}</li>" for p in problems)
    body = (
        "<p>The daily check of the DDVS audit trail found a problem:</p>"
        f"<ul>{items}</ul>"
        "<p>Do not ignore this. Open the admin console, Security, and run the audit chain check; compare with the "
        "latest backup and the stored daily anchors (audit-anchors/ in the object store).</p>"
    )
    queue_transactional_email(
        db, settings.SUPER_ADMIN_EMAIL, "ACTION REQUIRED: DDVS audit trail check failed", body, {"kind": "audit_check_failed"},
    )
