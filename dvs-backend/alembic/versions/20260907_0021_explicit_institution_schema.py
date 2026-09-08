"""Reconcile onboarding/trial columns previously added outside Alembic.

Supports clean installs and legacy automatic DDL. Downgrade preserves data.
"""
from alembic import op
import sqlalchemy as sa

revision = "20260907_0021"
down_revision = "86541d941e18"
branch_labels = None
depends_on = None


def upgrade():
    columns = {
        "registration_number": "VARCHAR(100)", "phone_number": "VARCHAR(50)",
        "physical_address": "VARCHAR(255)", "applicant_name": "VARCHAR(150)",
        "applicant_role": "VARCHAR(100)", "trial_start_date": "TIMESTAMP",
        "trial_end_date": "TIMESTAMP", "trial_doc_quota": "INTEGER NOT NULL DEFAULT 150",
        "docs_issued_count": "INTEGER NOT NULL DEFAULT 0", "selected_tier": "VARCHAR(50)",
        "billing_status": "VARCHAR(30) NOT NULL DEFAULT 'trial'",
        "paid_status": "VARCHAR(30) NOT NULL DEFAULT 'unpaid'", "payment_method": "VARCHAR(50)",
        "momo_transaction_reference": "VARCHAR(100)", "last_payment_date": "TIMESTAMP",
        "trial_paused": "BOOLEAN NOT NULL DEFAULT FALSE", "payment_claim_reference": "VARCHAR(100)",
        "payment_claim_payer_name": "VARCHAR(150)", "payment_claim_note": "TEXT",
        "payment_claim_submitted_at": "TIMESTAMP", "payment_confirmed_by_id": "UUID",
        "payment_confirmed_at": "TIMESTAMP", "payment_rejection_reason": "TEXT",
        "reg_num_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
        "phone_independently_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
        "web_presence_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
        "email_domain_verified": "BOOLEAN NOT NULL DEFAULT FALSE",
        "verification_notes": "TEXT", "more_info_request_note": "TEXT",
    }
    for name, column_type in columns.items():
        op.execute(sa.text(f"ALTER TABLE institutions ADD COLUMN IF NOT EXISTS {name} {column_type}"))
    inspector = sa.inspect(op.get_bind())
    actual = {column["name"]: column for column in inspector.get_columns("institutions")}
    for name in ("trial_start_date", "trial_end_date", "last_payment_date",
                 "payment_claim_submitted_at", "payment_confirmed_at"):
        if getattr(actual[name]["type"], "timezone", False):
            op.alter_column("institutions", name, type_=sa.DateTime(),
                            postgresql_using=f"{name} AT TIME ZONE 'UTC'")
    for name, default in {"trial_doc_quota": "150", "docs_issued_count": "0",
            "billing_status": "'trial'", "paid_status": "'unpaid'", "trial_paused": "false",
            "reg_num_verified": "false", "phone_independently_verified": "false",
            "web_presence_verified": "false", "email_domain_verified": "false"}.items():
        op.execute(sa.text(f"UPDATE institutions SET {name} = {default} WHERE {name} IS NULL"))
        op.alter_column("institutions", name, nullable=False)
    for name, size in {"billing_status": 30, "paid_status": 30, "payment_claim_payer_name": 150}.items():
        op.alter_column("institutions", name, type_=sa.String(size))

    # The previously published pricing migration also dropped these protections.
    for table, column, target in (
        ("password_reset_tokens", "user_id", "users"),
        ("subscription_reminder_logs", "institution_id", "institutions"),
        ("support_messages", "institution_id", "institutions"),
        ("support_messages", "sender_user_id", "users"),
    ):
        constraints = [fk for fk in inspector.get_foreign_keys(table) if fk["constrained_columns"] == [column]]
        if not any(fk.get("options", {}).get("ondelete") == "CASCADE" for fk in constraints):
            for fk in constraints:
                op.drop_constraint(fk["name"], table, type_="foreignkey")
            op.create_foreign_key(f"{table}_{column}_fkey", table, target, [column], ["id"], ondelete="CASCADE")
    if not any(c["name"] == "uq_sub_reminder_inst_key" for c in inspector.get_unique_constraints("subscription_reminder_logs")):
        op.create_unique_constraint("uq_sub_reminder_inst_key", "subscription_reminder_logs", ["institution_id", "reminder_key"])
    if not any(i["name"] == "ix_support_messages_status" for i in inspector.get_indexes("support_messages")):
        op.create_index("ix_support_messages_status", "support_messages", ["status"])
    with op.get_context().autocommit_block():
        op.execute("ALTER TYPE institution_status ADD VALUE IF NOT EXISTS 'needs_info'")


def downgrade():
    # These fields may predate this migration; never destroy payment records.
    pass
