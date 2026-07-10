"""add index on verification_logs.public_document_id

Revision ID: 20260622_0012
Revises: 20260621_0011
Create Date: 2026-06-22
"""
from alembic import op

revision = "20260622_0012"
down_revision = "20260621_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_verification_logs_public_document_id "
        "ON verification_logs (public_document_id)"
    )


def downgrade() -> None:
    op.execute(
        "DROP INDEX IF EXISTS ix_verification_logs_public_document_id"
    )
