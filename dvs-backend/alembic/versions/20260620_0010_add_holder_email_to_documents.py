"""add holder_email to documents

Revision ID: 20260620_0010
Revises: 20260429_0008
Create Date: 2026-06-20 10:00:00
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = "20260620_0010"
down_revision: Union[str, None] = "20260429_0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("holder_email", sa.String(200), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "holder_email")
