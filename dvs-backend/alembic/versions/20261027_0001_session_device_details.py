"""Remember which browser and address each sign-in came from, so people can see and end their own sessions.

Revision ID: 20261027_0001
Revises: 20261021_0001
Create Date: 2026-10-27

Both columns are optional: sessions that already exist simply show as "Unknown device".
"""
import sqlalchemy as sa
from alembic import op

revision = "20261027_0001"
down_revision = "20261021_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("refresh_sessions", sa.Column("user_agent", sa.String(length=300), nullable=True))
    op.add_column("refresh_sessions", sa.Column("ip_address", sa.String(length=45), nullable=True))


def downgrade() -> None:
    op.drop_column("refresh_sessions", "ip_address")
    op.drop_column("refresh_sessions", "user_agent")
