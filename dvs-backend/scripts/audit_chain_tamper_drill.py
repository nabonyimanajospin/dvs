#!/usr/bin/env python
"""Tamper detection drill on a scratch copy of audit_logs (superuser only)."""
from __future__ import annotations

import json
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.models.logs import AuditLog
from app.services.audit import verify_audit_chain

SCRATCH = "audit_logs_tamper_scratch"


def _migration_url() -> str:
    url = (settings.MIGRATION_DATABASE_URL or "").strip() or settings.DATABASE_URL
    if "postgres" not in url:
        raise SystemExit("Tamper drill requires PostgreSQL (MIGRATION_DATABASE_URL).")
    return url


def _reset_scratch(admin_engine) -> None:
    with admin_engine.connect() as conn:
        conn.execute(text(f"DROP TABLE IF EXISTS {SCRATCH}"))
        conn.execute(text(f"CREATE TABLE {SCRATCH} (LIKE audit_logs INCLUDING ALL)"))
        conn.execute(text(f"INSERT INTO {SCRATCH} SELECT * FROM audit_logs ORDER BY id"))
        conn.commit()


def _run_case(
    admin_engine,
    name: str,
    mutate_fn,
) -> None:
    _reset_scratch(admin_engine)
    mutate_fn(admin_engine)
    SessionLocal = sessionmaker(bind=admin_engine)
    session = SessionLocal()
    rows = session.execute(text(f"SELECT * FROM {SCRATCH} ORDER BY id ASC")).mappings().all()
    entries = [AuditLog(**dict(r)) for r in rows]
    from app.services.audit import _verify_chain_sequence

    result = _verify_chain_sequence(entries)
    session.close()
    print(f"\n=== {name} ===")
    print(json.dumps(result, indent=2, default=str))


def main() -> None:
    admin_url = _migration_url()
    admin_engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    with admin_engine.connect() as conn:
        baseline = conn.execute(text("SELECT count(*) FROM audit_logs")).scalar()
        pick = conn.execute(
            text(
                "SELECT id FROM audit_logs ORDER BY id OFFSET 50 LIMIT 1"
            )
        ).scalar()
        swap = conn.execute(
            text(
                "SELECT id FROM audit_logs ORDER BY id OFFSET 51 LIMIT 1"
            )
        ).scalar()
        delete_id = conn.execute(
            text(
                "SELECT id FROM audit_logs ORDER BY id OFFSET 60 LIMIT 1"
            )
        ).scalar()
    print(f"Baseline audit_logs rows: {baseline}")
    print(f"Tamper targets: modify id={pick}, swap ids={pick}/{swap}, delete id={delete_id}")

    def noop(_engine):
        return None

    def modify(engine):
        with engine.begin() as conn:
            conn.execute(
                text(f"UPDATE {SCRATCH} SET action = action || '_TAMPERED' WHERE id = :id"),
                {"id": pick},
            )

    def delete_row(engine):
        with engine.begin() as conn:
            conn.execute(text(f"DELETE FROM {SCRATCH} WHERE id = :id"), {"id": delete_id})

    def swap_hashes(engine):
        with engine.begin() as conn:
            ha = conn.execute(
                text(f"SELECT chain_hash FROM {SCRATCH} WHERE id = :id"),
                {"id": pick},
            ).scalar()
            hb = conn.execute(
                text(f"SELECT chain_hash FROM {SCRATCH} WHERE id = :id"),
                {"id": swap},
            ).scalar()
            conn.execute(
                text(f"UPDATE {SCRATCH} SET chain_hash = :h WHERE id = :id"),
                {"h": hb, "id": pick},
            )
            conn.execute(
                text(f"UPDATE {SCRATCH} SET chain_hash = :h WHERE id = :id"),
                {"h": ha, "id": swap},
            )

    _run_case(admin_engine, "BASELINE (scratch copy, unmodified)", noop)
    _run_case(admin_engine, "MODIFY (action tampered, hash unchanged)", modify)
    _run_case(admin_engine, "DELETE (middle row removed)", delete_row)
    _run_case(admin_engine, "SWAP (chain_hash exchanged between two rows)", swap_hashes)

    with admin_engine.connect() as conn:
        conn.execute(text(f"DROP TABLE IF EXISTS {SCRATCH}"))
        conn.commit()
    print("\nScratch table dropped.")


if __name__ == "__main__":
    main()
