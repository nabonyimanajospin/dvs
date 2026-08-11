"""Add unique constraint on institution_id + student_number.

Revision ID: 20260804_0014
Revises: 20260712_0013
Create Date: 2026-08-04
"""

from alembic import op
import sqlalchemy as sa


revision = "20260804_0014"
down_revision = "c8d9a8df7593"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    exists = conn.execute(
        sa.text(
            "SELECT 1 FROM pg_constraint WHERE conname = 'uq_students_institution_student_number'"
        )
    ).scalar()
    if not exists:
        op.create_unique_constraint(
            "uq_students_institution_student_number",
            "students",
            ["institution_id", "student_number"],
        )


def downgrade() -> None:
    op.drop_constraint("uq_students_institution_student_number", "students", type_="unique")
