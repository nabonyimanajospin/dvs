"""Remove student login codes and password reset links that older versions stored in email_outbox.

Both are now sent directly and never written to the database. This clears the text of every such row, and cancels
the ones still waiting so they cannot go out as empty emails.

This clean-up cannot be undone: the removed text was secret and is deliberately not kept anywhere, so ``downgrade``
changes nothing. The people affected can simply ask for a new code or link.

Revision ID: 20261226_0001
Revises: 20261029_0001
Create Date: 2026-12-26
"""
import sqlalchemy as sa
from alembic import op

revision = "20261226_0001"
down_revision = "20261029_0001"
branch_labels = None
depends_on = None

_SECRET_ROWS = "payload_metadata->>'type' IN ('student_portal_otp', 'password_reset')"


def upgrade() -> None:
    op.execute(sa.text(
        "UPDATE email_outbox SET status = 'cancelled', next_retry_at = NULL, "
        f"error_message = 'Cancelled: codes and reset links are no longer sent from the outbox.' WHERE status = 'pending' AND {_SECRET_ROWS}"
    ))
    op.execute(sa.text(f"UPDATE email_outbox SET body = '' WHERE {_SECRET_ROWS}"))


def downgrade() -> None:
    """Nothing to restore: the removed codes and links are gone on purpose."""
