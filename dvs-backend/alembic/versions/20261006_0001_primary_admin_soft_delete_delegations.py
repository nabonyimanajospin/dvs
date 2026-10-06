"""Add primary admin, user soft-delete, and role delegations.

Revision ID: 20261006_0001
Revises: 20261002_0002
Create Date: 2026-10-06
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID


revision = "20261006_0001"
down_revision = "20261002_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_primary_admin", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("users", sa.Column("deleted_at", sa.DateTime(), nullable=True))
    op.add_column("users", sa.Column("deleted_by", UUID(as_uuid=True), nullable=True))
    op.create_index("ix_users_deleted_at", "users", ["deleted_at"])
    op.create_index(
        "uq_users_one_primary_admin_per_institution",
        "users",
        ["institution_id"],
        unique=True,
        postgresql_where=sa.text("is_primary_admin IS TRUE AND deleted_at IS NULL"),
    )

    # Backfill: oldest active institution_admin per institution becomes primary.
    op.execute(
        """
        WITH ranked AS (
            SELECT id,
                   ROW_NUMBER() OVER (
                       PARTITION BY institution_id
                       ORDER BY created_at ASC, id ASC
                   ) AS rn
            FROM users
            WHERE role = 'institution_admin'
              AND institution_id IS NOT NULL
              AND is_active IS TRUE
              AND deleted_at IS NULL
        )
        UPDATE users
        SET is_primary_admin = TRUE
        WHERE id IN (SELECT id FROM ranked WHERE rn = 1)
        """
    )

    op.create_table(
        "role_delegations",
        sa.Column("id", UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("institution_id", UUID(as_uuid=True), sa.ForeignKey("institutions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("grantor_user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("grantee_user_id", UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_role_delegations_institution_id", "role_delegations", ["institution_id"])
    op.create_index("ix_role_delegations_grantee_user_id", "role_delegations", ["grantee_user_id"])
    op.create_index("ix_role_delegations_expires_at", "role_delegations", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_role_delegations_expires_at", table_name="role_delegations")
    op.drop_index("ix_role_delegations_grantee_user_id", table_name="role_delegations")
    op.drop_index("ix_role_delegations_institution_id", table_name="role_delegations")
    op.drop_table("role_delegations")
    op.drop_index("uq_users_one_primary_admin_per_institution", table_name="users")
    op.drop_index("ix_users_deleted_at", table_name="users")
    op.drop_column("users", "deleted_by")
    op.drop_column("users", "deleted_at")
    op.drop_column("users", "is_primary_admin")
