"""add institution flexibility and document evidence type

Revision ID: 20260428_0007
Revises: 20260427_0006
Create Date: 2026-04-28 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB


revision: str = "20260428_0007"
down_revision: Union[str, None] = "20260427_0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Institution flexibility columns
    op.add_column("institutions", sa.Column("has_students", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("institutions", sa.Column("has_courses", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("institutions", sa.Column("has_grades", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("institutions", sa.Column("holder_label", sa.String(50), nullable=False, server_default="Student"))
    op.add_column("institutions", sa.Column("default_evidence_type", sa.String(30), nullable=False, server_default="full_transcript"))
    op.add_column("institutions", sa.Column("logo_url", sa.String(500), nullable=True))
    op.add_column("institutions", sa.Column("website", sa.String(255), nullable=True))
    op.add_column("institutions", sa.Column("allow_public_pdf", sa.Boolean(), nullable=False, server_default="true"))

    # Document evidence type and metadata columns
    op.add_column("documents", sa.Column("evidence_type", sa.String(30), nullable=False, server_default="full_transcript"))
    op.add_column("documents", sa.Column("document_metadata", JSONB(), nullable=False, server_default="{}"))


def downgrade() -> None:
    op.drop_column("documents", "document_metadata")
    op.drop_column("documents", "evidence_type")
    op.drop_column("institutions", "allow_public_pdf")
    op.drop_column("institutions", "website")
    op.drop_column("institutions", "logo_url")
    op.drop_column("institutions", "default_evidence_type")
    op.drop_column("institutions", "holder_label")
    op.drop_column("institutions", "has_grades")
    op.drop_column("institutions", "has_courses")
    op.drop_column("institutions", "has_students")
