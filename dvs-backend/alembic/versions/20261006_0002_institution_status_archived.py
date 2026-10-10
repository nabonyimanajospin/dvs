"""Add 'archived' to the institution_status enum.

The Python InstitutionStatus enum and the archive endpoint already use
'archived', but no earlier migration added it to the Postgres type.

Revision ID: 20261006_0002
Revises: 20261006_0001
Create Date: 2026-10-06
"""
from alembic import op


revision = "20261006_0002"
down_revision = "20261006_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ALTER TYPE ... ADD VALUE cannot run inside a transaction block on older Postgres.
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE institution_status ADD VALUE IF NOT EXISTS 'archived'")


def downgrade() -> None:
    # Postgres cannot drop an enum value safely; archived rows may exist. Intentionally a no-op.
    pass
