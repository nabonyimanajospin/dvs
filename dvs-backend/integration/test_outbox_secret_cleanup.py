"""The clean-up migration removes stored codes and reset links, and nothing else."""
import importlib.util
import os
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

pytestmark = pytest.mark.skipif(os.environ.get("RUN_POSTGRES_TESTS") != "1", reason="needs PostgreSQL")

MIGRATION = Path(__file__).resolve().parents[1] / "alembic/versions/20261226_0001_clear_secrets_from_email_outbox.py"


def test_secrets_are_removed_and_other_email_is_untouched():
    spec = importlib.util.spec_from_file_location("outbox_cleanup", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    engine = sa.create_engine(os.environ["MIGRATION_DATABASE_URL"])
    with engine.connect() as connection:
        outer = connection.begin()
        connection.execute(sa.text("DELETE FROM email_outbox"))
        for kind, status in [("student_portal_otp", "pending"), ("password_reset", "sent"), ("password_reset", "pending"), ("dispute_outcome", "pending")]:
            connection.execute(sa.text(
                "INSERT INTO email_outbox (id, recipient, subject, body, status, attempts, payload_metadata, created_at) "
                "VALUES (gen_random_uuid(), 'a@b.test', 's', 'text 482913', :status, 0, jsonb_build_object('type', CAST(:kind AS text)), now())"
            ), {"kind": kind, "status": status})
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            migration.downgrade()
            migration.upgrade()
        rows = connection.execute(sa.text("SELECT payload_metadata->>'type', status, body FROM email_outbox")).all()
        outer.rollback()
    engine.dispose()

    assert sorted(tuple(r) for r in rows) == [
        ("dispute_outcome", "pending", "text 482913"),
        ("password_reset", "cancelled", ""),
        ("password_reset", "sent", ""),
        ("student_portal_otp", "cancelled", ""),
    ]
