"""Institution application details: type, accreditation body and the accreditation document.

Revision ID: 20261011_0003
Revises: 20261011_0002
"""
import sqlalchemy as sa
from alembic import op

revision = "20261011_0003"
down_revision = "20261011_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("institutions", sa.Column("institution_type", sa.String(50), nullable=True))
    op.add_column("institutions", sa.Column("accreditation_body", sa.String(150), nullable=True))
    op.add_column("institutions", sa.Column("accreditation_file_key", sa.String(300), nullable=True))
    op.add_column("institutions", sa.Column("accreditation_file_name", sa.String(200), nullable=True))
    op.add_column("institutions", sa.Column("accreditation_file_sha256", sa.String(64), nullable=True))


def downgrade() -> None:
    for column in ("accreditation_file_sha256", "accreditation_file_name", "accreditation_file_key", "accreditation_body", "institution_type"):
        op.drop_column("institutions", column)
