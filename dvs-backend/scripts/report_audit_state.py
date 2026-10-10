#!/usr/bin/env python
"""Read-only: scratch-table presence + live audit chain (app DATABASE_URL)."""
from __future__ import annotations

import json
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, text

from app.core.config import settings
from app.core.database import SessionLocal
from app.services.audit import verify_audit_chain

SCRATCH = "audit_logs_tamper_scratch"
SEED = "audit_logs_tamper_seed"


def main() -> None:
    app_url = settings.DATABASE_URL
    user = app_url.split("@")[0].split("://")[-1].split(":")[0]
    print("DATABASE_URL user:", user)
    print("AUDIT_HMAC_LEGACY_KEYS set:", bool((os.environ.get("AUDIT_HMAC_LEGACY_KEYS") or settings.AUDIT_HMAC_LEGACY_KEYS or "").strip()))

    engine = create_engine(app_url)
    with engine.connect() as conn:
        live_count = conn.execute(text("SELECT count(*) FROM audit_logs")).scalar()
        live_min = conn.execute(text("SELECT min(id), max(id) FROM audit_logs")).one()
        gaps = conn.execute(
            text(
                """
                SELECT id + 1 AS gap_start
                FROM audit_logs a
                WHERE NOT EXISTS (SELECT 1 FROM audit_logs b WHERE b.id = a.id + 1)
                  AND a.id < (SELECT max(id) FROM audit_logs)
                ORDER BY id
                """
            )
        ).fetchall()
        scratch = conn.execute(text("SELECT to_regclass('public.audit_logs_tamper_scratch')")).scalar()
        seed = conn.execute(text("SELECT to_regclass('public.audit_logs_tamper_seed')")).scalar()
        print("live audit_logs count:", live_count, "id_min:", live_min[0], "id_max:", live_min[1])
        print("live id gaps after:", [row[0] for row in gaps])
        print("scratch table to_regclass:", scratch)
        print("seed table to_regclass:", seed)

    db = SessionLocal()
    try:
        result = verify_audit_chain(db)
        print("live verify_audit_chain:")
        print(json.dumps(result, indent=2, default=str))
    finally:
        db.close()


if __name__ == "__main__":
    main()
