"""add custom id agreement timestamp

Revision ID: 20260423_0002
Revises: 20260422_0001
Create Date: 2026-04-23 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20260423_0002"
down_revision: Union[str, None] = "20260422_0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("custom_id_agreed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "custom_id_agreed_at")
