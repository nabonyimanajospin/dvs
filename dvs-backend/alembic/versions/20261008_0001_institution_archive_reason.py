"""Store the archive reason shown to verifiers.

Revision ID: 20261008_0001
Revises: 20261006_0003
Create Date: 2026-10-08
"""
from alembic import op
import sqlalchemy as sa


revision = "20261008_0001"
down_revision = "20261006_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("institutions", sa.Column("archive_reason", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("institutions", "archive_reason")
