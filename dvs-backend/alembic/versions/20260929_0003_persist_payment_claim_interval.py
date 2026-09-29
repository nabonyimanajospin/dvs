"""Persist the interval selected when reporting a manual payment.

Revision ID: 20260929_0003
Revises: 20260929_0002
"""

from alembic import op
import sqlalchemy as sa

revision = "20260929_0003"
down_revision = "20260929_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("institutions", sa.Column("payment_claim_interval", sa.String(10), nullable=True))


def downgrade() -> None:
    op.drop_column("institutions", "payment_claim_interval")
