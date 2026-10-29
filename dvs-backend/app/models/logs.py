import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class VerificationLog(Base):
    __tablename__ = "verification_logs"
    __table_args__ = (
        Index("ix_verification_logs_checked_at", "checked_at"),
        Index("ix_verification_logs_outcome_checked_at", "outcome", "checked_at"),
        # An institution's verification history is a short range scan on this, however large the log grows.
        Index("ix_verification_logs_institution_id_checked_at", "institution_id", "checked_at"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_document_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    # The institution the checked document belongs to (empty when the ID matched no document).
    institution_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("institutions.id", ondelete="SET NULL", name="fk_verification_logs_institution_id"), nullable=True
    )
    outcome: Mapped[str] = mapped_column(String(20), nullable=False)
    requester_ip: Mapped[str | None] = mapped_column(String(80), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # How the check was made: id (typed), qr (the scanner in the page), link (a printed QR code or a shared link,
    # opened directly), file (PDF upload) or api (an access key). Empty for checks made before this was recorded.
    method: Mapped[str | None] = mapped_column(String(10), nullable=True)
    checked_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_created_at", "created_at"),
        Index("ix_audit_logs_action_created_at", "action", "created_at"),
        # Already created by migrations; declared here so `alembic check` sees no drift.
        Index("ix_audit_logs_target_action", "target_id", "action"),
        Index("ix_audit_logs_target_created_at", "target_id", "created_at"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    actor_role: Mapped[str | None] = mapped_column(String(50), nullable=True)
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str] = mapped_column(String(80), nullable=False)
    target_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    metadata_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    chain_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
