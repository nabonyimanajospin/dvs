"""Add subscription plans, institution subscriptions, and billing records.

Revision ID: 20260804_0015
Revises: 20260804_0014
"""

import uuid
from datetime import datetime, timezone

import sqlalchemy as sa
from alembic import op

revision = "20260804_0015"
down_revision = "20260804_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    subscription_status = sa.Enum(
        "active", "cancelled", "past_due", name="subscription_status", create_type=True
    )
    billing_record_status = sa.Enum(
        "pending", "paid", "waived", "failed", name="billing_record_status", create_type=True
    )

    op.create_table(
        "subscription_plans",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("slug", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("price_monthly_cents", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="RWF"),
        sa.Column("document_limit_monthly", sa.Integer(), nullable=True),
        sa.Column("user_limit", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_selectable", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("slug"),
    )

    op.create_table(
        "institution_subscriptions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=False),
        sa.Column("status", subscription_status, nullable=False, server_default="active"),
        sa.Column("is_comped", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("comp_reason", sa.String(length=255), nullable=True),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("current_period_start", sa.DateTime(), nullable=False),
        sa.Column("current_period_end", sa.DateTime(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plan_id"], ["subscription_plans.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("institution_id"),
    )

    op.create_table(
        "billing_records",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("plan_id", sa.Uuid(), nullable=True),
        sa.Column("amount_cents", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="RWF"),
        sa.Column("status", billing_record_status, nullable=False, server_default="waived"),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column("period_start", sa.DateTime(), nullable=True),
        sa.Column("period_end", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["plan_id"], ["subscription_plans.id"]),
        sa.PrimaryKeyConstraint("id"),
    )

    conn = op.get_bind()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    free_id = uuid.uuid4()
    standard_id = uuid.uuid4()
    enterprise_id = uuid.uuid4()

    conn.execute(
        sa.text(
            """
            INSERT INTO subscription_plans
            (id, slug, name, description, price_monthly_cents, currency,
             document_limit_monthly, user_limit, is_active, is_selectable, sort_order, created_at)
            VALUES
            (:free_id, 'free', 'Free (Early Access)', 'Full platform access at no cost during the DDVS pilot and early access period.',
             0, 'RWF', NULL, NULL, true, true, 0, :now),
            (:standard_id, 'standard', 'Standard', 'For growing institutions — pricing will apply when billing goes live.',
             5000000, 'RWF', 500, 25, true, false, 1, :now),
            (:enterprise_id, 'enterprise', 'Enterprise', 'Custom limits and support for large institutions.',
             0, 'RWF', NULL, NULL, true, false, 2, :now)
            """
        ),
        {"free_id": free_id, "standard_id": standard_id, "enterprise_id": enterprise_id, "now": now},
    )

    institutions = conn.execute(sa.text("SELECT id FROM institutions")).fetchall()
    for (institution_id,) in institutions:
        conn.execute(
            sa.text(
                """
                INSERT INTO institution_subscriptions
                (id, institution_id, plan_id, status, is_comped, comp_reason,
                 started_at, current_period_start, current_period_end, notes)
                VALUES
                (:id, :institution_id, :plan_id, 'active', true, 'Early access — no charges during pilot',
                 :now, :now, NULL, NULL)
                """
            ),
            {"id": uuid.uuid4(), "institution_id": institution_id, "plan_id": free_id, "now": now},
        )


def downgrade() -> None:
    op.drop_table("billing_records")
    op.drop_table("institution_subscriptions")
    op.drop_table("subscription_plans")
    op.execute("DROP TYPE IF EXISTS billing_record_status")
    op.execute("DROP TYPE IF EXISTS subscription_status")
