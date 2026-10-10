"""Saved certificate batches, recipients, files, and match items.

Revision ID: 20261009_0001
Revises: 20261008_0002
Create Date: 2026-10-09

recipient_id is set only when a row holds the person-and-type slot
(auto-confirmed or later confirmed). Suggestions stay in candidate_ids.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

JSON_TYPE = sa.JSON().with_variant(JSONB(), "postgresql")


revision = "20261009_0001"
down_revision = "20261008_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "certificate_batches",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("default_document_type", sa.String(length=10), nullable=False),
        sa.Column("default_evidence_type", sa.String(length=30), nullable=False),
        sa.Column("default_department", sa.String(length=120), nullable=False),
        sa.Column("default_issue_year", sa.Integer(), nullable=False),
        sa.Column("default_grade_class", sa.String(length=80), nullable=True),
        sa.Column("notify_holders", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("heartbeat_at", sa.DateTime(), nullable=True),
        sa.Column("analysis_error", sa.Text(), nullable=True),
        sa.Column("upload_notices", JSON_TYPE, nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"]),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_certificate_batches_institution_id", "certificate_batches", ["institution_id"])
    op.create_index("ix_certificate_batches_status", "certificate_batches", ["status"])
    op.create_index("ix_certificate_batches_expires_at", "certificate_batches", ["expires_at"])

    op.create_table(
        "batch_recipients",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("full_name", sa.String(length=200), nullable=False),
        sa.Column("normalized_name", sa.String(length=200), nullable=False),
        sa.Column("student_number", sa.String(length=80), nullable=True),
        sa.Column("email", sa.String(length=200), nullable=True),
        sa.Column("programme", sa.String(length=200), nullable=True),
        sa.Column("department", sa.String(length=120), nullable=True),
        sa.Column("grade_class", sa.String(length=80), nullable=True),
        sa.Column("issue_year", sa.Integer(), nullable=True),
        sa.Column("document_type", sa.String(length=10), nullable=True),
        sa.Column("evidence_type", sa.String(length=30), nullable=True),
        sa.Column("file_name", sa.String(length=180), nullable=True),
        sa.Column("source", sa.String(length=20), nullable=False),
        sa.Column("source_line", sa.Integer(), nullable=True),
        sa.Column("conflict_code", sa.String(length=40), nullable=True),
        sa.Column("conflict_detail", sa.Text(), nullable=True),
        sa.Column("recognized_student_id", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["batch_id"], ["certificate_batches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recognized_student_id"], ["students.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_batch_recipients_batch_id", "batch_recipients", ["batch_id"])
    op.create_index("ix_batch_recipients_institution_id", "batch_recipients", ["institution_id"])

    op.create_table(
        "batch_files",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("original_filename", sa.String(length=180), nullable=False),
        sa.Column("storage_key", sa.String(length=300), nullable=True),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("text_status", sa.String(length=20), nullable=False),
        sa.Column("extracted_text", sa.Text(), nullable=True),
        sa.Column("already_registered", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["batch_id"], ["certificate_batches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("batch_id", "sha256", name="uq_batch_files_batch_sha256"),
    )
    op.create_index("ix_batch_files_batch_id", "batch_files", ["batch_id"])
    op.create_index("ix_batch_files_institution_id", "batch_files", ["institution_id"])

    op.create_table(
        "batch_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("file_id", sa.Uuid(), nullable=False),
        sa.Column("recipient_id", sa.Uuid(), nullable=True),
        sa.Column("document_type", sa.String(length=10), nullable=False),
        sa.Column("evidence_type", sa.String(length=30), nullable=False),
        sa.Column("department", sa.String(length=120), nullable=False),
        sa.Column("grade_class", sa.String(length=80), nullable=True),
        sa.Column("issue_year", sa.Integer(), nullable=False),
        sa.Column("match_status", sa.String(length=32), nullable=False),
        sa.Column("match_tier", sa.Integer(), nullable=True),
        sa.Column("match_method", sa.String(length=32), nullable=True),
        sa.Column("reason", sa.String(length=200), nullable=False),
        sa.Column("detail", sa.String(length=300), nullable=True),
        sa.Column("candidate_ids", JSON_TYPE, nullable=False),
        sa.Column("warnings", JSON_TYPE, nullable=False),
        sa.Column("registration_status", sa.String(length=32), nullable=True),
        sa.Column("registered_document_id", sa.Uuid(), nullable=True),
        sa.Column("claimed_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["batch_id"], ["certificate_batches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["file_id"], ["batch_files.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recipient_id"], ["batch_recipients.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["registered_document_id"], ["documents.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("batch_id", "recipient_id", "document_type", name="uq_batch_items_recipient_type"),
        sa.UniqueConstraint("registered_document_id", name="uq_batch_items_registered_document"),
    )
    op.create_index("ix_batch_items_batch_id", "batch_items", ["batch_id"])
    op.create_index("ix_batch_items_institution_id", "batch_items", ["institution_id"])
    op.create_index("ix_batch_items_file_id", "batch_items", ["file_id"])

    op.create_table(
        "batch_item_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("batch_id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.Uuid(), nullable=False),
        sa.Column("actor_user_id", sa.Uuid(), nullable=True),
        sa.Column("event_type", sa.String(length=40), nullable=False),
        sa.Column("payload", JSON_TYPE, nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["actor_user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["batch_id"], ["certificate_batches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["institution_id"], ["institutions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["item_id"], ["batch_items.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_batch_item_events_batch_id", "batch_item_events", ["batch_id"])
    op.create_index("ix_batch_item_events_item_id", "batch_item_events", ["item_id"])
    op.create_index("ix_batch_item_events_institution_id", "batch_item_events", ["institution_id"])


def downgrade() -> None:
    op.drop_table("batch_item_events")
    op.drop_table("batch_items")
    op.drop_table("batch_files")
    op.drop_table("batch_recipients")
    op.drop_table("certificate_batches")
