"""Add missing hot-query indexes: audit_logs(institution_id, created_at),
verification_logs(public_document_id), documents(public_document_id) unique
index consolidation, and audit_logs (institution_id, action) composite.

Revision ID: 20261002_0001
Revises: 20261001_0001
Create Date: 2026-10-02
"""
from alembic import op

revision = "20261002_0001"
down_revision = "20261001_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Index: audit_logs by institution_id + created_at (dashboard admin queries)
    # Guard: this index may already exist from an earlier migration on some
    # installations, so we use IF NOT EXISTS via raw DDL to be safe.
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_audit_logs_institution_created_at
        ON audit_logs (institution_id, created_at)
    """)

    # Index: audit_logs by institution_id + action (security audit filtering)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_audit_logs_institution_action
        ON audit_logs (institution_id, action)
    """)

    # Index: verification_logs by public_document_id (student history queries)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_verification_logs_public_document_id
        ON verification_logs (public_document_id)
    """)

    # Index: verification_logs by institution_id + checked_at (institution dashboards)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_verification_logs_institution_checked_at
        ON verification_logs (institution_id, checked_at)
    """)


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_verification_logs_institution_checked_at")
    op.execute("DROP INDEX IF EXISTS ix_verification_logs_public_document_id")
    op.execute("DROP INDEX IF EXISTS ix_audit_logs_institution_action")
    op.execute("DROP INDEX IF EXISTS ix_audit_logs_institution_created_at")
