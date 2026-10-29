"""Record how each verification was made: typed ID, in-page QR scan, opened link, PDF upload or access key.

Only adds a nullable column, so it is safe on a live database; checks made earlier simply have no method.

Revision ID: 20261029_0001
Revises: 20261027_0004
Create Date: 2026-10-29
"""
import sqlalchemy as sa
from alembic import op

revision = "20261029_0001"
down_revision = "20261027_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("verification_logs", sa.Column("method", sa.String(length=10), nullable=True))


def downgrade() -> None:
    op.drop_column("verification_logs", "method")
