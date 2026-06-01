"""add document modification tracking

Revision ID: 20260426_0005
Revises: 20260425_0004
Create Date: 2026-04-26 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "20260426_0005"
down_revision: Union[str, None] = "20260425_0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("last_modified_by", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("documents", sa.Column("last_modified_at", sa.DateTime(), nullable=True))
    op.add_column("documents", sa.Column("modification_reason", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "modification_reason")
    op.drop_column("documents", "last_modified_at")
    op.drop_column("documents", "last_modified_by")
