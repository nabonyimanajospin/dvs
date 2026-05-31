"""add institution signing keys

Revision ID: 20260424_0003
Revises: 20260423_0002
Create Date: 2026-04-24 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "20260424_0003"
down_revision: Union[str, None] = "20260423_0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("institutions", sa.Column("signing_private_key_pem", sa.Text(), nullable=True))
    op.add_column("institutions", sa.Column("signing_public_key_pem", sa.Text(), nullable=True))
    op.add_column("institutions", sa.Column("signing_key_created_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("institutions", "signing_key_created_at")
    op.drop_column("institutions", "signing_public_key_pem")
    op.drop_column("institutions", "signing_private_key_pem")
