"""Add soft-delete columns (deleted_at, deleted_by) to documents table.

Revision ID: 20261002_0002
Revises: 20261002_0001
Create Date: 2026-10-02

Soft-delete preserves the full audit trail when a document is removed.
Any code that deletes a document must set deleted_at and deleted_by instead of
calling db.delete(doc). All list/fetch queries must include:
    .filter(Document.deleted_at.is_(None))

An index on deleted_at keeps filtered scans fast even at large table sizes.
"""
from alembic import op
import sqlalchemy as sa

revision = "20261002_0002"
down_revision = "20261002_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "documents",
        sa.Column("deleted_at", sa.DateTime(), nullable=True),
    )
    op.add_column(
        "documents",
        sa.Column("deleted_by", sa.String(length=200), nullable=True),
    )
    # Index for efficient "WHERE deleted_at IS NULL" scans.
    # This is the most common query pattern — fetching non-deleted documents.
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_documents_deleted_at
        ON documents (deleted_at)
    """)


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_documents_deleted_at")
    op.drop_column("documents", "deleted_by")
    op.drop_column("documents", "deleted_at")
