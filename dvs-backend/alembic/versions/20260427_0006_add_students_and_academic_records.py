"""add students and academic records

Revision ID: 20260427_0006
Revises: 20260426_0005
Create Date: 2026-04-27 10:00:00
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "20260427_0006"
down_revision: Union[str, None] = "20260426_0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "students",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("institution_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("institutions.id"), nullable=False),
        sa.Column("student_number", sa.String(80), nullable=False),
        sa.Column("full_name", sa.String(200), nullable=False),
        sa.Column("national_id", sa.String(80), nullable=True),
        sa.Column("date_of_birth", sa.Date(), nullable=True),
        sa.Column("email", sa.String(200), nullable=True),
        sa.Column("phone", sa.String(30), nullable=True),
        sa.Column("program", sa.String(200), nullable=True),
        sa.Column("department", sa.String(120), nullable=True),
        sa.Column("level", sa.String(80), nullable=True),
        sa.Column("enrollment_year", sa.Integer(), nullable=True),
        sa.Column("graduation_year", sa.Integer(), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_students_institution_id", "students", ["institution_id"])
    op.create_index("ix_students_student_number", "students", ["student_number"])

    op.create_table(
        "academic_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("student_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("students.id"), nullable=False),
        sa.Column("institution_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("institutions.id"), nullable=False),
        sa.Column("course_code", sa.String(30), nullable=True),
        sa.Column("course_name", sa.String(200), nullable=False),
        sa.Column("credits", sa.Integer(), nullable=True),
        sa.Column("grade", sa.String(10), nullable=True),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("semester", sa.String(30), nullable=True),
        sa.Column("academic_year", sa.String(20), nullable=True),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_academic_records_student_id", "academic_records", ["student_id"])

    op.add_column("documents", sa.Column("student_id", postgresql.UUID(as_uuid=True), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "student_id")
    op.drop_table("academic_records")
    op.drop_table("students")
