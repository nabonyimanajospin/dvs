"""The daily audit check catches what a hash chain alone cannot: entries cut off the end."""
import json
from datetime import datetime, timezone

from app.core.config import settings
from app.models.logs import AuditLog
from app.models.outbox import EmailOutbox
from app.services.audit import write_audit_log
from app.services.audit_anchor import ANCHOR_PREFIX, LATEST_KEY, check_audit_chain_and_anchor


class MemoryStore:
    """Stands in for the object store: remembers what was saved."""

    def __init__(self):
        self.files: dict[str, bytes] = {}

    def save(self, key, data):
        self.files[key] = data

    def read(self, key):
        return self.files[key]

    def exists(self, key):
        return key in self.files


def _entries(db, count, start=0):
    for i in range(start, start + count):
        write_audit_log(db, action=f"test.event.{i}", target_type="test", target_id=str(i), actor_user_id=None, actor_role="test")
    db.flush()


def _day(day):
    return datetime(2026, 10, day, 2, 0, tzinfo=timezone.utc)


def _alerts(db):
    return db.query(EmailOutbox).filter(EmailOutbox.recipient == settings.SUPER_ADMIN_EMAIL.lower()).all()


def test_the_first_check_records_an_anchor_and_finds_nothing_wrong(db):
    _entries(db, 5)
    store = MemoryStore()
    outcome = check_audit_chain_and_anchor(db, store=store, now=_day(1))

    assert outcome["ok"] and outcome["problems"] == []
    latest = json.loads(store.files[LATEST_KEY])
    assert latest["entries"] == outcome["entries"] >= 5
    assert f"{ANCHOR_PREFIX}/2026-10-01.json" in store.files


def test_a_log_that_only_grew_stays_clean_and_the_anchor_moves_forward(db):
    _entries(db, 3)
    store = MemoryStore()
    first = check_audit_chain_and_anchor(db, store=store, now=_day(1))
    _entries(db, 4, start=10)
    second = check_audit_chain_and_anchor(db, store=store, now=_day(2))

    assert second["ok"], second["problems"]
    assert second["entries"] == first["entries"] + 4
    assert json.loads(store.files[LATEST_KEY])["entries"] == second["entries"]


def test_entries_cut_off_the_end_are_reported_and_the_reference_point_does_not_move(db):
    _entries(db, 6)
    store = MemoryStore()
    clean = check_audit_chain_and_anchor(db, store=store, now=_day(1))
    anchor_before = store.files[LATEST_KEY]

    newest_two = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(2).all()
    for row in newest_two:
        db.delete(row)
    db.flush()

    outcome = check_audit_chain_and_anchor(db, store=store, now=_day(2))
    assert not outcome["ok"]
    assert any("entries were removed" in problem for problem in outcome["problems"])
    assert store.files[LATEST_KEY] == anchor_before  # still compares against the last clean state
    assert outcome["entries"] == clean["entries"] - 2

    alerts = _alerts(db)
    assert alerts and alerts[-1].payload_metadata["kind"] == "audit_check_failed"
    assert "removed" in alerts[-1].body

    # Reported again tomorrow until somebody deals with it, not just once.
    again = check_audit_chain_and_anchor(db, store=store, now=_day(3))
    assert not again["ok"]


def test_a_rewritten_entry_is_reported(db):
    _entries(db, 4)
    store = MemoryStore()
    check_audit_chain_and_anchor(db, store=store, now=_day(1))
    recorded = json.loads(store.files[LATEST_KEY])["last_id"]

    row = db.get(AuditLog, recorded)
    row.chain_hash = "0" * 64
    db.flush()

    outcome = check_audit_chain_and_anchor(db, store=store, now=_day(2))
    assert not outcome["ok"]
    assert any("changed or removed" in problem or "no longer verifies" in problem for problem in outcome["problems"])
