"""Persist template generation jobs.

Revision ID: 20261008_0002
Revises: 20261008_0001
Create Date: 2026-10-08
"""
from alembic import op
import sqlalchemy as sa


revision = "20261008_0002"
down_revision = "20261008_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "template_generation_jobs",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("template_id", sa.Uuid(), nullable=False),
        sa.Column("actor_user_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("success_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("failed_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["template_id"], ["document_templates.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_template_generation_jobs_institution_id", "template_generation_jobs", ["institution_id"])
    op.create_index("ix_template_generation_jobs_template_id", "template_generation_jobs", ["template_id"])
    op.create_index("ix_template_generation_jobs_status", "template_generation_jobs", ["status"])


def downgrade() -> None:
    op.drop_index("ix_template_generation_jobs_status", table_name="template_generation_jobs")
    op.drop_index("ix_template_generation_jobs_template_id", table_name="template_generation_jobs")
    op.drop_index("ix_template_generation_jobs_institution_id", table_name="template_generation_jobs")
    op.drop_table("template_generation_jobs")
