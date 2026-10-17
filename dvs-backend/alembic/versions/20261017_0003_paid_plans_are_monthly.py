"""Paid plans are monthly: 30-day periods, not a year.

Revision ID: 20261017_0003
Revises: 20261017_0002
Create Date: 2026-10-17

Billing is monthly only. The Starter, Growth and Institutional plans were still stored as yearly (interval "year",
365 days) with the monthly price kept as one tenth of an annual figure. The screens already showed "per month", but a
payment started a one-year period. This sets the three plans to a 30-day month and shortens any paid period that
was granted for longer than one month, counting from the day that period started.
"""
from alembic import op

revision = "20261017_0003"
down_revision = "20261017_0002"
branch_labels = None
depends_on = None

PAID = "('starter', 'growth', 'institutional')"


def upgrade() -> None:
    op.execute(
        f"UPDATE subscription_plans SET billing_interval = 'month', period_days = 30 WHERE slug IN {PAID}"
    )
    op.execute(
        f"""
        UPDATE institution_subscriptions
        SET current_period_end = current_period_start + interval '30 days'
        WHERE is_comped = false
          AND current_period_end IS NOT NULL
          AND current_period_end > current_period_start + interval '30 days'
          AND plan_id IN (SELECT id FROM subscription_plans WHERE slug IN {PAID})
        """
    )


def downgrade() -> None:
    # The old yearly periods are not restored: the data they described was wrong for a monthly-only product.
    pass
