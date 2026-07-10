import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Enum, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.enums import DocumentStatus


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    public_document_id: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    institution_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("institutions.id"), nullable=False)
    holder_name: Mapped[str] = mapped_column(String(200), nullable=False)
    document_type: Mapped[str] = mapped_column(String(20), nullable=False)
    department: Mapped[str] = mapped_column(String(120), nullable=False)
    issue_year: Mapped[int] = mapped_column(nullable=False)
    grade_class: Mapped[str | None] = mapped_column(String(80), nullable=True)
    evidence_type: Mapped[str] = mapped_column(String(30), default="full_transcript", nullable=False)
    document_metadata: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    status: Mapped[DocumentStatus] = mapped_column(
        Enum(DocumentStatus, name="document_status"),
        default=DocumentStatus.active,
        nullable=False,
    )
    revoke_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    qr_code_path: Mapped[str] = mapped_column(String(255), nullable=False)
    file_object_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    file_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    file_hash_checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    file_hash_check_failed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    stamped_pdf_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    signature: Mapped[str | None] = mapped_column(Text, nullable=True)
    verification_pin_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    custom_id_agreed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_modified_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    last_modified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    modification_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    student_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("students.id"), nullable=True)
    holder_email: Mapped[str | None] = mapped_column(String(200), nullable=True)

    institution = relationship("Institution")
    creator = relationship("User", foreign_keys=[created_by])
    student = relationship("Student")
