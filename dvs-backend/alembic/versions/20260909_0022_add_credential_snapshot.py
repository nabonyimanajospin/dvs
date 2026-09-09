"""Add credential_snapshot and snapshot_version to documents.

T03 — Immutable credential snapshot frozen at approval time.
Both columns are nullable so all existing documents remain valid (legacy path).
Downgrade drops them without data loss (the data was never the source of truth).
"""
from alembic import op
import sqlalchemy as sa

revision = "20260909_0022"
down_revision = "20260907_0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("credential_snapshot", sa.Text(), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("snapshot_version", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("documents", "snapshot_version")
    op.drop_column("documents", "credential_snapshot")
