"""add document file hash check cache

Revision ID: 20260429_0008
Revises: 05a633039720
Create Date: 2026-04-29 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20260429_0008"
down_revision: Union[str, None] = "05a633039720"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("file_hash_checked_at", sa.DateTime(), nullable=True))
    op.add_column("documents", sa.Column("file_hash_check_failed_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "file_hash_check_failed_at")
    op.drop_column("documents", "file_hash_checked_at")
