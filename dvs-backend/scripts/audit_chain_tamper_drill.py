#!/usr/bin/env python
"""Current-era tamper drill on an isolated scratch table (superuser only).

Does not read or write production audit_logs. Builds ~20 rows through the
real write_audit_log() with the runtime AUDIT_HMAC_KEY and empty legacy keys.
"""
from __future__ import annotations

import json
import os
import sys
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import DateTime, Integer, String, Text, Uuid, create_engine, text
from sqlalchemy.orm import Mapped, Session, mapped_column, sessionmaker

from app.core.config import settings
from app.core.database import Base
from app.services import audit as audit_mod
from app.services.audit import (
    _compute_chain_hash,
    _iso_utc,
    _verify_chain_sequence,
    write_audit_log,
)

SCRATCH = "audit_logs_tamper_scratch"
SEED = "audit_logs_tamper_seed"
SEQ = "audit_logs_tamper_scratch_id_seq"
N_ROWS = 20


class ScratchAuditLog(Base):
    __tablename__ = SCRATCH
    __table_args__ = {"extend_existing": True}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    actor_role: Mapped[str | None] = mapped_column(String(50), nullable=True)
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str] = mapped_column(String(80), nullable=False)
    target_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    metadata_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at = mapped_column(DateTime, nullable=False)
    chain_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)


def _migration_url() -> str:
    url = (settings.MIGRATION_DATABASE_URL or "").strip() or settings.DATABASE_URL
    if "postgres" not in url:
        raise SystemExit("Tamper drill requires PostgreSQL (MIGRATION_DATABASE_URL).")
    return url


def _setup_scratch(conn) -> None:
    conn.execute(text(f"DROP TABLE IF EXISTS {SEED}"))
    conn.execute(text(f"DROP TABLE IF EXISTS {SCRATCH}"))
    conn.execute(text(f"DROP SEQUENCE IF EXISTS {SEQ}"))
    conn.execute(text(f"CREATE SEQUENCE {SEQ}"))
    conn.execute(
        text(
            f"CREATE TABLE {SCRATCH} (LIKE audit_logs INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)"
        )
    )
    conn.execute(text(f"ALTER TABLE {SCRATCH} ALTER COLUMN id DROP DEFAULT"))
    conn.execute(text(f"ALTER TABLE {SCRATCH} ALTER COLUMN id SET DEFAULT nextval('{SEQ}')"))
    conn.execute(text(f"ALTER SEQUENCE {SEQ} OWNED BY {SCRATCH}.id"))


def _seed_current_era(engine) -> None:
    SessionLocal = sessionmaker(bind=engine)
    db: Session = SessionLocal()
    try:
        actor = uuid.uuid4()
        for i in range(N_ROWS):
            write_audit_log(
                db,
                action=f"drill.step.{i + 1:02d}",
                target_type="tamper_drill",
                target_id=f"scratch-{i + 1:02d}",
                actor_user_id=actor,
                actor_role="super_admin",
                metadata={"n": i + 1, "source": "current_era_scratch"},
            )
        db.commit()
    finally:
        db.close()
    with engine.begin() as conn:
        conn.execute(text(f"DROP TABLE IF EXISTS {SEED}"))
        conn.execute(text(f"CREATE TABLE {SEED} AS TABLE {SCRATCH}"))


def _restore(engine) -> None:
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {SCRATCH}"))
        conn.execute(text(f"INSERT INTO {SCRATCH} SELECT * FROM {SEED}"))


def _verify(engine) -> dict:
    SessionLocal = sessionmaker(bind=engine)
    db = SessionLocal()
    try:
        entries = db.query(ScratchAuditLog).order_by(ScratchAuditLog.id.asc()).all()
        return _verify_chain_sequence(entries)
    finally:
        db.close()


def _print_case(name: str, result: dict) -> None:
    print(f"\n=== {name} ===")
    print(json.dumps(result, indent=2, default=str))


def _ids(engine) -> list[int]:
    with engine.connect() as conn:
        return [row[0] for row in conn.execute(text(f"SELECT id FROM {SCRATCH} ORDER BY id"))]


def _row(engine, row_id: int) -> dict:
    with engine.connect() as conn:
        mapping = conn.execute(
            text(f"SELECT * FROM {SCRATCH} WHERE id = :id"),
            {"id": row_id},
        ).mappings().one()
        return dict(mapping)


def _prev_hash(engine, row_id: int) -> str | None:
    with engine.connect() as conn:
        return conn.execute(
            text(f"SELECT chain_hash FROM {SCRATCH} WHERE id < :id ORDER BY id DESC LIMIT 1"),
            {"id": row_id},
        ).scalar()


def _iso_for_row(row: dict) -> str:
    ts = row["created_at"]
    return _iso_utc(ts)


def main() -> None:
    settings.AUDIT_HMAC_LEGACY_KEYS = ""
    if (settings.AUDIT_HMAC_LEGACY_KEYS or "").strip():
        raise SystemExit("AUDIT_HMAC_LEGACY_KEYS must be empty for this drill.")

    audit_mod.AuditLog = ScratchAuditLog
    admin_engine = create_engine(_migration_url())

    with admin_engine.begin() as conn:
        _setup_scratch(conn)

    try:
        _seed_current_era(admin_engine)
        ids = _ids(admin_engine)
        print(f"Scratch table: {SCRATCH} (production audit_logs untouched)")
        print(f"AUDIT_HMAC_KEY length={len(settings.AUDIT_HMAC_KEY)} legacy_keys={settings.AUDIT_HMAC_LEGACY_KEYS!r}")
        print(f"Fresh current-era rows via write_audit_log: {len(ids)} ids={ids}")
        mid = ids[9]
        mid_next = ids[10]
        last = ids[-1]
        print(f"Attack targets: mid={mid}, mid_next={mid_next}, last={last}")

        _print_case(
            "BASELINE (20 current-HMAC rows, empty AUDIT_HMAC_LEGACY_KEYS)",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        with admin_engine.begin() as conn:
            conn.execute(
                text(f"UPDATE {SCRATCH} SET action = action || '_TAMPERED' WHERE id = :id"),
                {"id": mid},
            )
        _print_case(
            f"MODIFY without recomputing (id={mid} action suffix, hash left as written)",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        row = _row(admin_engine, mid)
        prev = _prev_hash(admin_engine, mid)
        new_action = row["action"] + "_UNKEYED"
        unkeyed = _compute_chain_hash(
            prev_hash=prev,
            action=new_action,
            target_type=row["target_type"],
            target_id=row["target_id"],
            actor_user_id=str(row["actor_user_id"]) if row["actor_user_id"] else None,
            actor_role=row["actor_role"],
            created_at_iso=_iso_for_row(row),
            metadata_json=row["metadata_json"] or "{}",
            use_hmac=False,
        )
        with admin_engine.begin() as conn:
            conn.execute(
                text(f"UPDATE {SCRATCH} SET action = :a, chain_hash = :h WHERE id = :id"),
                {"a": new_action, "h": unkeyed, "id": mid},
            )
        _print_case(
            f"MODIFY + recompute unkeyed NUL (id={mid}; expect era_downgrade)",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        row = _row(admin_engine, mid)
        prev = _prev_hash(admin_engine, mid)
        new_action = row["action"] + "_WRONGKEY"
        wrong = _compute_chain_hash(
            prev_hash=prev,
            action=new_action,
            target_type=row["target_type"],
            target_id=row["target_id"],
            actor_user_id=str(row["actor_user_id"]) if row["actor_user_id"] else None,
            actor_role=row["actor_role"],
            created_at_iso=_iso_for_row(row),
            metadata_json=row["metadata_json"] or "{}",
            use_hmac=True,
            hmac_key=b"wrong-hmac-key-not-the-runtime-key!!",
        )
        with admin_engine.begin() as conn:
            conn.execute(
                text(f"UPDATE {SCRATCH} SET action = :a, chain_hash = :h WHERE id = :id"),
                {"a": new_action, "h": wrong, "id": mid},
            )
        _print_case(
            f"MODIFY + recompute with a wrong HMAC key (id={mid})",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        with admin_engine.begin() as conn:
            conn.execute(text(f"DELETE FROM {SCRATCH} WHERE id = :id"), {"id": mid})
        _print_case(
            f"DELETE middle row (removed id={mid}; successor was id={mid_next})",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        a, b = mid, mid_next
        ra, rb = _row(admin_engine, a), _row(admin_engine, b)
        cols = (
            "action",
            "target_type",
            "target_id",
            "actor_user_id",
            "actor_role",
            "metadata_json",
            "created_at",
            "chain_hash",
        )
        with admin_engine.begin() as conn:
            conn.execute(
                text(
                    f"""
                    UPDATE {SCRATCH} SET
                      action=:action, target_type=:target_type, target_id=:target_id,
                      actor_user_id=:actor_user_id, actor_role=:actor_role,
                      metadata_json=:metadata_json, created_at=:created_at,
                      chain_hash=:chain_hash
                    WHERE id = :id
                    """
                ),
                {**{c: rb[c] for c in cols}, "id": a},
            )
            conn.execute(
                text(
                    f"""
                    UPDATE {SCRATCH} SET
                      action=:action, target_type=:target_type, target_id=:target_id,
                      actor_user_id=:actor_user_id, actor_role=:actor_role,
                      metadata_json=:metadata_json, created_at=:created_at,
                      chain_hash=:chain_hash
                    WHERE id = :id
                    """
                ),
                {**{c: ra[c] for c in cols}, "id": b},
            )
        _print_case(
            f"SWAP two current-era rows (ids {a} and {b}, ids kept)",
            _verify(admin_engine),
        )

        _restore(admin_engine)
        with admin_engine.begin() as conn:
            conn.execute(text(f"DELETE FROM {SCRATCH} WHERE id = :id"), {"id": last})
        remaining = _ids(admin_engine)
        result = _verify(admin_engine)
        _print_case(
            f"DELETE last row (removed id={last}; remaining={remaining})",
            result,
        )
        print(
            "\nLAST-ROW DELETION (plain): the verifier does "
            + ("CATCH" if not result.get("integrity_ok") else "NOT catch")
            + " tail truncation. Remaining rows still form a valid current-HMAC chain, "
            "so integrity_ok/protected_ok/ok stay true. External head-hash anchoring is required."
        )
    finally:
        with admin_engine.begin() as conn:
            conn.execute(text(f"DROP TABLE IF EXISTS {SEED}"))
            conn.execute(text(f"DROP TABLE IF EXISTS {SCRATCH}"))
        print("\nScratch tables dropped. Production audit_logs unchanged.")


if __name__ == "__main__":
    main()
