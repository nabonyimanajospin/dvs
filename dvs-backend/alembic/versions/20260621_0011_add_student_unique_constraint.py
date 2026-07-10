"""add unique constraint on students institution_id and student_number

Revision ID: 20260621_0011
Revises: 20260620_0010
Create Date: 2026-06-21 10:00:00
"""

from typing import Sequence, Union
from alembic import op

revision: str = "20260621_0011"
down_revision: Union[str, None] = "20260620_0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_unique_constraint(
        "uq_students_institution_student_number",
        "students",
        ["institution_id", "student_number"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "uq_students_institution_student_number",
        "students",
        type_="unique",
    )
