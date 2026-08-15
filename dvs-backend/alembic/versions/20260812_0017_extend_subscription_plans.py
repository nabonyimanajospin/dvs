"""Extend subscription plans for pricing cards + period billing.

Revision ID: 20260812_0017
Revises: 20260812_0016
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "20260812_0017"
down_revision = "20260812_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    is_pg = bind.dialect.name == "postgresql"
    json_type = postgresql.JSONB() if is_pg else sa.JSON()

    op.add_column(
        "subscription_plans",
        sa.Column(
            "features",
            json_type,
            nullable=False,
            server_default=sa.text("'[]'" if not is_pg else "'[]'::jsonb"),
        ),
    )
    op.add_column("subscription_plans", sa.Column("badge", sa.String(length=60), nullable=True))
    op.add_column(
        "subscription_plans",
        sa.Column("cta_label", sa.String(length=80), nullable=False, server_default="Select plan"),
    )
    op.add_column(
        "subscription_plans",
        sa.Column("billing_interval", sa.String(length=20), nullable=False, server_default="month"),
    )
    op.add_column(
        "subscription_plans",
        sa.Column("period_days", sa.Integer(), nullable=False, server_default="30"),
    )
    op.add_column(
        "subscription_plans",
        sa.Column("trial_days", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "subscription_plans",
        sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )

    op.execute("UPDATE subscription_plans SET currency = 'USD' WHERE currency = 'RWF'")


def downgrade() -> None:
    op.drop_column("subscription_plans", "is_public")
    op.drop_column("subscription_plans", "trial_days")
    op.drop_column("subscription_plans", "period_days")
    op.drop_column("subscription_plans", "billing_interval")
    op.drop_column("subscription_plans", "cta_label")
    op.drop_column("subscription_plans", "badge")
    op.drop_column("subscription_plans", "features")
