"""add comp_end_date to institution_subscriptions

Revision ID: 20260929_0001
Revises: 8c4e610c0cf5
Create Date: 2026-09-29 00:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20260929_0001"
down_revision: Union[str, None] = "8c4e610c0cf5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "institution_subscriptions",
        sa.Column("comp_end_date", sa.DateTime(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("institution_subscriptions", "comp_end_date")
