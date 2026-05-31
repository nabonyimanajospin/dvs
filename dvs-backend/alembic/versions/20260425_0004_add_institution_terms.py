"""add institution terms agreement

Revision ID: 20260425_0004
Revises: 20260424_0003
Create Date: 2026-04-25 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20260425_0004"
down_revision: Union[str, None] = "20260424_0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("institutions", sa.Column("terms_agreed_at", sa.DateTime(), nullable=True))
    op.add_column("institutions", sa.Column("terms_agreed_ip", sa.String(80), nullable=True))


def downgrade() -> None:
    op.drop_column("institutions", "terms_agreed_ip")
    op.drop_column("institutions", "terms_agreed_at")
