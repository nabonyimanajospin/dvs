import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, JSONB_Type


class EmailOutbox(Base):
    """
    Q34/P01 — Transactional Email Outbox Model.
    Persists email tasks inside database transactions to prevent lost email notifications
    and thread exhaustion.
    """
    __tablename__ = "email_outbox"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    recipient: Mapped[str] = mapped_column(String(255), nullable=False)
    subject: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="pending", index=True, nullable=False)  # pending, sent, failed, not_sent (no mail server set up), cancelled
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload_metadata: Mapped[dict] = mapped_column(JSONB_Type, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Retry back-off: when set, the outbox worker skips this row until now() >= next_retry_at.
    # NULL means "ready immediately" (new entries and successfully-sent rows).
    next_retry_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True, index=True)

