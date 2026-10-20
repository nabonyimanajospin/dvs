"""Registrars request a revocation; an institution admin decides.

Revision ID: 20261020_0001
Revises: 20261017_0003
Create Date: 2026-10-20

Issuing already needs two people (a registrar submits, an admin approves). Revoking did not: a registrar could
withdraw a live credential on their own. These three columns hold an open revocation request. While one is open the
document keeps its status and stays verifiable, so nothing changes for the public until an admin approves.
"""
import sqlalchemy as sa
from alembic import op

revision = "20261020_0001"
down_revision = "20261017_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("revoke_requested_at", sa.DateTime(), nullable=True))
    op.add_column("documents", sa.Column("revoke_requested_by", sa.Uuid(), nullable=True))
    op.add_column("documents", sa.Column("revoke_request_reason", sa.Text(), nullable=True))
    # The admin queue only ever asks "which documents have an open request", so index just those rows.
    op.create_index(
        "ix_documents_open_revoke_requests",
        "documents",
        ["institution_id", "revoke_requested_at"],
        postgresql_where=sa.text("revoke_requested_at IS NOT NULL AND deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_documents_open_revoke_requests", table_name="documents")
    op.drop_column("documents", "revoke_request_reason")
    op.drop_column("documents", "revoke_requested_by")
    op.drop_column("documents", "revoke_requested_at")
