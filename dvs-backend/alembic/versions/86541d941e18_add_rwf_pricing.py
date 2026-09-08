"""Add RWF pricing without unrelated destructive schema alterations.

The original revision depended on import-time DDL and failed on fresh databases.
Existing deployments are reconciled by 20260907_0021; do not restamp them.
"""
from alembic import op
import sqlalchemy as sa

revision = "86541d941e18"
down_revision = "20260822_0020"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("subscription_plans", sa.Column("price_annual_rwf", sa.Integer(), server_default="0", nullable=False))
    op.add_column("subscription_plans", sa.Column("overage_per_doc_rwf", sa.Integer(), server_default="0", nullable=False))

def downgrade():
    op.drop_column("subscription_plans", "overage_per_doc_rwf")
    op.drop_column("subscription_plans", "price_annual_rwf")
