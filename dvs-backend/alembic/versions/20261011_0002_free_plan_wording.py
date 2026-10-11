"""Say what the Free plan really is: a trial of 90 days or 150 documents.

Revision ID: 20261011_0002
Revises: 20261011_0001
"""
import sqlalchemy as sa
from alembic import op

revision = "20261011_0002"
down_revision = "20261011_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE subscription_plans SET description = :d, badge = 'Free trial' WHERE slug = 'free'"
    ), {"d": "Try everything free for 90 days or your first 150 documents, whichever comes first."})


def downgrade() -> None:
    op.get_bind().execute(sa.text(
        "UPDATE subscription_plans SET description = :d, badge = 'Current early access' WHERE slug = 'free'"
    ), {"d": "Early access for every institution. The platform is free right now."})
