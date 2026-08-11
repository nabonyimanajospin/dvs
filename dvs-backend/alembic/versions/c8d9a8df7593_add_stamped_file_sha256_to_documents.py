"""add stamped_file_sha256 to documents

Revision ID: c8d9a8df7593
Revises: 20260712_0013
Create Date: 2026-07-13 00:39:10.717370
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'c8d9a8df7593'
down_revision: Union[str, None] = '20260712_0013'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("stamped_file_sha256", sa.String(length=64), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "stamped_file_sha256")
