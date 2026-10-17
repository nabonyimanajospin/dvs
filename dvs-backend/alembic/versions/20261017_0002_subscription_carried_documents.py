"""Subscriptions can carry unused documents into a renewed period.

Revision ID: 20261017_0002
Revises: 20261017_0001
Create Date: 2026-10-17

When an institution renews the same paid plan before the period ends, the documents it did not use are added to the
new period instead of being lost. Existing subscriptions start at 0, which changes nothing for them.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261017_0002"
down_revision = "20261017_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "institution_subscriptions",
        sa.Column("carried_documents", sa.Integer(), nullable=False, server_default="0"),
    )


def downgrade() -> None:
    op.drop_column("institution_subscriptions", "carried_documents")
