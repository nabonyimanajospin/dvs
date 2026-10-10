"""Add support_messages.sender_role and support_replies.

Revision ID: 20261006_0003
Revises: 20261006_0002
Create Date: 2026-10-06

Existing support_messages.sender_role values are left NULL (no backfill).
"""
from alembic import op
import sqlalchemy as sa


revision = "20261006_0003"
down_revision = "20261006_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "support_messages",
        sa.Column("sender_role", sa.String(length=50), nullable=True),
    )
    op.create_table(
        "support_replies",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("author_user_id", sa.Uuid(), nullable=False),
        sa.Column("author_role", sa.String(length=50), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("read_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["author_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["message_id"], ["support_messages.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_support_replies_message_id", "support_replies", ["message_id"])


def downgrade() -> None:
    op.drop_index("ix_support_replies_message_id", table_name="support_replies")
    op.drop_table("support_replies")
    op.drop_column("support_messages", "sender_role")
