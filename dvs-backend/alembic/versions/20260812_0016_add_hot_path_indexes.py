"""Add hot-path indexes for document lists, verify, and dashboard filters.

Revision ID: 20260812_0016
Revises: 20260804_0015

Balanced for query speed without heavy covering indexes: composites match
list/stats filters; hash/lookup columns match verify-file and audit alerts.
"""

from alembic import op

revision = "20260812_0016"
down_revision = "20260804_0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_documents_institution_id_created_at",
        "documents",
        ["institution_id", "created_at"],
    )
    op.create_index(
        "ix_documents_institution_id_status",
        "documents",
        ["institution_id", "status"],
    )
    op.create_index("ix_documents_student_id", "documents", ["student_id"])
    op.create_index("ix_documents_status", "documents", ["status"])
    op.create_index(
        "ix_documents_stamped_file_sha256",
        "documents",
        ["stamped_file_sha256"],
    )
    op.create_index("ix_documents_file_sha256", "documents", ["file_sha256"])

    op.create_index(
        "ix_verification_logs_checked_at",
        "verification_logs",
        ["checked_at"],
    )
    op.create_index(
        "ix_verification_logs_outcome_checked_at",
        "verification_logs",
        ["outcome", "checked_at"],
    )

    op.create_index("ix_audit_logs_created_at", "audit_logs", ["created_at"])
    op.create_index(
        "ix_audit_logs_action_created_at",
        "audit_logs",
        ["action", "created_at"],
    )

    op.create_index("ix_users_institution_id", "users", ["institution_id"])


def downgrade() -> None:
    op.drop_index("ix_users_institution_id", table_name="users")
    op.drop_index("ix_audit_logs_action_created_at", table_name="audit_logs")
    op.drop_index("ix_audit_logs_created_at", table_name="audit_logs")
    op.drop_index("ix_verification_logs_outcome_checked_at", table_name="verification_logs")
    op.drop_index("ix_verification_logs_checked_at", table_name="verification_logs")
    op.drop_index("ix_documents_file_sha256", table_name="documents")
    op.drop_index("ix_documents_stamped_file_sha256", table_name="documents")
    op.drop_index("ix_documents_status", table_name="documents")
    op.drop_index("ix_documents_student_id", table_name="documents")
    op.drop_index("ix_documents_institution_id_status", table_name="documents")
    op.drop_index("ix_documents_institution_id_created_at", table_name="documents")
