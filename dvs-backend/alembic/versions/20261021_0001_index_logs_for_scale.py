"""Make the institution verification history fast when the log gets large.

Revision ID: 20261021_0001
Revises: 20261020_0002
Create Date: 2026-10-21

The verification history found an institution's checks by "every check of any of its documents", which reads the
whole log table (measured with 400,000 checks: 130-230 ms per page view, growing with everyone's logs). Each check now
records the institution it belongs to, indexed with the time, so the page is a short range scan (0.1-0.5 ms for a page,
2-35 ms for the count). Existing rows are filled in from their documents.

(An index on audit_logs.actor_user_id was tried and left out: the institution audit page filters with an OR that
PostgreSQL does not answer from that index, so it only added write cost.)
"""
import sqlalchemy as sa
from alembic import op

revision = "20261021_0001"
down_revision = "20261020_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("verification_logs", sa.Column("institution_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_verification_logs_institution_id", "verification_logs", "institutions", ["institution_id"], ["id"], ondelete="SET NULL"
    )
    # Fill in the existing checks from the document each one was about.
    op.execute(
        """
        UPDATE verification_logs AS log
        SET institution_id = doc.institution_id
        FROM documents AS doc
        WHERE doc.public_document_id = log.public_document_id
        """
    )
    op.create_index("ix_verification_logs_institution_id_checked_at", "verification_logs", ["institution_id", "checked_at"])


def downgrade() -> None:
    op.drop_index("ix_verification_logs_institution_id_checked_at", table_name="verification_logs")
    op.drop_constraint("fk_verification_logs_institution_id", "verification_logs", type_="foreignkey")
    op.drop_column("verification_logs", "institution_id")
