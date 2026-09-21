"""Add MFA columns to users table.

R01 — Administrative MFA (TOTP).

Adds three nullable columns to the ``users`` table:
  mfa_secret_encrypted  — AES-GCM encrypted TOTP secret (via KMS)
  mfa_enabled           — whether MFA is active for this account
  mfa_recovery_codes    — JSON list of hashed single-use recovery codes

Revision ID: 20260921_0001_add_mfa_columns
Revises: c8d9a8df7593
Create Date: 2026-09-21
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "20260921_0001_add_mfa_columns"
down_revision = "a4763a05685e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("mfa_secret_encrypted", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("mfa_enabled", sa.Boolean(), nullable=False, server_default="false"))
    op.add_column("users", sa.Column("mfa_recovery_codes", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "mfa_recovery_codes")
    op.drop_column("users", "mfa_enabled")
    op.drop_column("users", "mfa_secret_encrypted")
