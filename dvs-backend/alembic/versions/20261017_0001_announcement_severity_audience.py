"""Announcements get a severity and an audience.

Revision ID: 20261017_0001
Revises: 20261011_0003
Create Date: 2026-10-17

severity: information, warning or critical (how loudly it is shown).
audience: institutions (signed-in staff), public (the public website) or all.
Existing notices keep their old behaviour: information, for institutions.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261017_0001"
down_revision = "20261011_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("announcements", sa.Column("severity", sa.String(length=12), nullable=False, server_default="info"))
    op.add_column("announcements", sa.Column("audience", sa.String(length=12), nullable=False, server_default="institutions"))


def downgrade() -> None:
    op.drop_column("announcements", "audience")
    op.drop_column("announcements", "severity")
