import hashlib
import hmac
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.logs import AuditLog
from app.services.audit import (
    ChainEra,
    _classify_stored_hash,
    _compute_pipe_era_hash,
    verify_audit_chain,
    write_audit_log,
)


def test_pipe_era_hash_matches_initial_writer_formula():
    prev = "GENESIS"
    action = "institution.approve"
    target_id = "abc"
    meta = '{"x":1}'
    stored = hashlib.sha256(f"{prev}|{action}|{target_id}|{meta}".encode()).hexdigest()
    assert stored == _compute_pipe_era_hash(prev, action, target_id, meta)
    assert (
        _classify_stored_hash(
            stored=stored,
            prev_hash=None,
            action=action,
            target_type="institution",
            target_id=target_id,
            actor_user_id=None,
            actor_role="super_admin",
            created_at_iso="2026-01-01T00:00:00+00:00",
            metadata_json=meta,
        )
        == ChainEra.PIPE
    )


def test_retired_hmac_key_classified_as_legacy(monkeypatch):
    from app.core import config as config_module

    monkeypatch.setattr(config_module.settings, "AUDIT_HMAC_KEY", "c" * 32)
    monkeypatch.setattr(
        config_module.settings,
        "AUDIT_HMAC_LEGACY_KEYS",
        "retired-key-at-least-32-chars-long!!",
    )
    fields = [
        "GENESIS",
        "auth.login.success",
        "user",
        "u1",
        "",
        "super_admin",
        "2026-09-22T00:00:00+00:00",
        "{}",
    ]
    content = "\x00".join(fields).encode()
    stored = hmac.new(b"retired-key-at-least-32-chars-long!!", content, hashlib.sha256).hexdigest()
    assert (
        _classify_stored_hash(
            stored=stored,
            prev_hash=None,
            action="auth.login.success",
            target_type="user",
            target_id="u1",
            actor_user_id=None,
            actor_role="super_admin",
            created_at_iso="2026-09-22T00:00:00+00:00",
            metadata_json="{}",
        )
        == ChainEra.LEGACY_HMAC
    )

    monkeypatch.setattr(config_module.settings, "AUDIT_HMAC_LEGACY_KEYS", "")
    assert (
        _classify_stored_hash(
            stored=stored,
            prev_hash=None,
            action="auth.login.success",
            target_type="user",
            target_id="u1",
            actor_user_id=None,
            actor_role="super_admin",
            created_at_iso="2026-09-22T00:00:00+00:00",
            metadata_json="{}",
        )
        is None
    )


def test_current_era_row_with_unkeyed_hash_fails_downgrade(monkeypatch):
    from app.core import config as config_module

    monkeypatch.setattr(config_module.settings, "AUDIT_HMAC_KEY", "d" * 32)
    monkeypatch.setattr(config_module.settings, "AUDIT_HMAC_LEGACY_KEYS", "")

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    admin_id = uuid4()
    with Session(engine) as db:
        write_audit_log(
            db,
            action="auth.login.success",
            target_type="user",
            target_id="downgrade-test-1",
            actor_user_id=admin_id,
            actor_role="super_admin",
            metadata={"step": 1},
        )
        write_audit_log(
            db,
            action="auth.login.success",
            target_type="user",
            target_id="downgrade-test-2",
            actor_user_id=admin_id,
            actor_role="super_admin",
            metadata={"step": 2},
        )
        db.commit()
        rows = db.query(AuditLog).order_by(AuditLog.id.asc()).all()
        first, second = rows[-2], rows[-1]
        prev = first.chain_hash
        ts = second.created_at.replace(tzinfo=timezone.utc)
        iso = ts.astimezone(timezone.utc).isoformat()
        meta = second.metadata_json or "{}"
        unkeyed = hashlib.sha256(
            "\x00".join(
                [
                    prev or "GENESIS",
                    second.action,
                    second.target_type,
                    second.target_id or "",
                    str(admin_id),
                    second.actor_role or "",
                    iso,
                    meta,
                ]
            ).encode()
        ).hexdigest()
        db.execute(text("UPDATE audit_logs SET chain_hash = :h WHERE id = :id"), {"h": unkeyed, "id": second.id})
        db.commit()

        result = verify_audit_chain(db)
        assert result["integrity_ok"] is False
        assert result["violation_kind"] == "era_downgrade"
        assert result["first_violation_id"] == second.id
        assert result["ok"] is False

    engine.dispose()


def test_fresh_chain_reports_integrity_and_protected(db):
    admin_id = uuid4()
    write_audit_log(
        db,
        action="probe.action",
        target_type="system",
        target_id="probe-1",
        actor_user_id=admin_id,
        actor_role="super_admin",
    )
    db.commit()
    result = verify_audit_chain(db)
    assert result["integrity_ok"] is True
    assert result["protected_ok"] is True
    assert result["ok"] is True
    assert result["era_coverage"]["current_protected"] >= 1
