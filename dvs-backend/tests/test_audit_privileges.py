from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from sqlalchemy.orm import Session

from app.core.audit_privileges import assert_runtime_cannot_mutate_audit_logs


def test_sqlite_runtime_skips_privilege_check():
    bind = SimpleNamespace(dialect=SimpleNamespace(name="sqlite"))
    db = MagicMock(spec=Session)
    db.get_bind.return_value = bind
    assert_runtime_cannot_mutate_audit_logs(db)
    db.execute.assert_not_called()


def test_verify_script_is_the_production_hmac_verifier():
    from pathlib import Path

    source = Path("scripts/verify_audit_chain.py").read_text(encoding="utf-8")
    assert "from app.services.audit import verify_audit_chain" in source
    assert "repair_audit_chain" not in source


def test_postgres_runtime_rejects_update_privilege():
    bind = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
    db = MagicMock(spec=Session)
    db.get_bind.return_value = bind
    db.execute.return_value.mappings.return_value.one.return_value = {
        "select": True,
        "insert": True,
        "update": True,
        "delete": False,
        "truncate": False,
    }
    with pytest.raises(RuntimeError, match="must not have UPDATE"):
        assert_runtime_cannot_mutate_audit_logs(db)


def test_postgres_runtime_rejects_delete_and_truncate():
    bind = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
    db = MagicMock(spec=Session)
    db.get_bind.return_value = bind
    db.execute.return_value.mappings.return_value.one.return_value = {
        "select": True,
        "insert": True,
        "update": False,
        "delete": True,
        "truncate": True,
    }
    with pytest.raises(RuntimeError, match="must not have"):
        assert_runtime_cannot_mutate_audit_logs(db)
