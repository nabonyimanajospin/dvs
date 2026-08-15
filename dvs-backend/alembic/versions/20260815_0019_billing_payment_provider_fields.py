"""Add payment provider fields for card checkout.

Revision ID: 20260815_0019
Revises: 20260815_0018
"""

from alembic import op
import sqlalchemy as sa

revision = "20260815_0019"
down_revision = "20260815_0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("billing_records", sa.Column("payment_provider", sa.String(20), nullable=True))
    op.add_column("billing_records", sa.Column("provider_reference", sa.String(255), nullable=True))
    op.create_index(
        "ix_billing_records_provider_reference",
        "billing_records",
        ["provider_reference"],
        unique=False,
    )
    op.add_column(
        "institution_subscriptions",
        sa.Column("payment_customer_id", sa.String(255), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("institution_subscriptions", "payment_customer_id")
    op.drop_index("ix_billing_records_provider_reference", table_name="billing_records")
    op.drop_column("billing_records", "provider_reference")
    op.drop_column("billing_records", "payment_provider")
