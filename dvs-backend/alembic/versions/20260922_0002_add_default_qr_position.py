"""Add default_qr_position column to institutions table.

Revision ID: 20260922_0002_qr_pos
Revises: 20260922_0001_outbox_retry
Create Date: 2026-09-22
"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "20260922_0002_qr_pos"
down_revision = "20260922_0001_outbox_retry"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [col["name"] for col in inspector.get_columns("institutions")]

    if "default_qr_position" not in columns:
        op.add_column(
            "institutions",
            sa.Column("default_qr_position", sa.String(20), nullable=False, server_default="bottom_right"),
        )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [col["name"] for col in inspector.get_columns("institutions")]

    if "default_qr_position" in columns:
        op.drop_column("institutions", "default_qr_position")
