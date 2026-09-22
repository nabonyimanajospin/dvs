"""Create email_outbox table or add next_retry_at column if exists.

Q34/P01 — Transactional Outbox for resilient email delivery.
Ensures email_outbox table exists with next_retry_at column and indexes.

Revision ID: 20260922_0001_outbox_retry
Revises: 20260921_0001_add_mfa_columns
Create Date: 2026-09-22
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic (<= 32 characters).
revision = "20260922_0001_outbox_retry"
down_revision = "20260921_0001_add_mfa_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    tables = inspector.get_table_names()

    json_col_type = sa.JSON().with_variant(JSONB, "postgresql")

    if "email_outbox" not in tables:
        op.create_table(
            "email_outbox",
            sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
            sa.Column("recipient", sa.String(255), nullable=False),
            sa.Column("subject", sa.String(255), nullable=False),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
            sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("error_message", sa.Text(), nullable=True),
            sa.Column("payload_metadata", json_col_type, nullable=False, server_default="{}"),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.Column("sent_at", sa.DateTime(), nullable=True),
            sa.Column("next_retry_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_email_outbox_status", "email_outbox", ["status"], unique=False)
        op.create_index("ix_email_outbox_next_retry_at", "email_outbox", ["next_retry_at"], unique=False)
    else:
        columns = [col["name"] for col in inspector.get_columns("email_outbox")]
        if "next_retry_at" not in columns:
            op.add_column(
                "email_outbox",
                sa.Column("next_retry_at", sa.DateTime(), nullable=True),
            )
            op.create_index(
                "ix_email_outbox_next_retry_at",
                "email_outbox",
                ["next_retry_at"],
                unique=False,
            )


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    tables = inspector.get_table_names()

    if "email_outbox" in tables:
        op.drop_table("email_outbox")
