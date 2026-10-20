"""Keep the reason each template row failed.

Revision ID: 20261020_0002
Revises: 20261020_0001
Create Date: 2026-10-20

A template batch only recorded how many rows succeeded and failed, so the person had no way to learn which rows
failed or why. This column holds a short list of {"row": n, "error": "reason"} for the failed rows.
"""
import sqlalchemy as sa
from alembic import op

revision = "20261020_0002"
down_revision = "20261020_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("template_generation_jobs", sa.Column("row_errors", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("template_generation_jobs", "row_errors")
