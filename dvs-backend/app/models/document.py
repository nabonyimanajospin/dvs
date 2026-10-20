import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.core.database import Base, JSONB_Type
from app.models.enums import DocumentStatus, DocumentType


class Document(Base):
    __tablename__ = "documents"
    __table_args__ = (
        Index("ix_documents_institution_id_created_at", "institution_id", "created_at"),
        Index("ix_documents_institution_id_status", "institution_id", "status"),
        Index("ix_documents_student_id", "student_id"),
        Index("ix_documents_status", "status"),
        Index("ix_documents_stamped_file_sha256", "stamped_file_sha256"),
        Index("ix_documents_file_sha256", "file_sha256"),
        Index("ix_documents_deleted_at", "deleted_at"),
        Index(
            "ix_documents_open_revoke_requests",
            "institution_id",
            "revoke_requested_at",
            postgresql_where=text("revoke_requested_at IS NOT NULL AND deleted_at IS NULL"),
        ),
        ForeignKeyConstraint(
            ["student_id", "institution_id"],
            ["students.id", "students.institution_id"],
            name="fk_documents_student_institution",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    public_document_id: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    institution_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("institutions.id"), nullable=False)
    holder_name: Mapped[str] = mapped_column(String(200), nullable=False)
    document_type: Mapped[str] = mapped_column(String(20), nullable=False)
    department: Mapped[str] = mapped_column(String(120), nullable=False)
    issue_year: Mapped[int] = mapped_column(nullable=False)

    @validates("document_type")
    def validate_document_type(self, key, value):
        if not value:
            raise ValueError("document_type cannot be empty")
        valid_values = {t.value.lower() for t in DocumentType}
        if str(value).lower() not in valid_values:
            raise ValueError(f"Invalid document_type '{value}'. Must be one of {[t.value for t in DocumentType]}")
        return str(value)
    grade_class: Mapped[str | None] = mapped_column(String(80), nullable=True)
    evidence_type: Mapped[str] = mapped_column(String(30), default="full_transcript", nullable=False)
    document_metadata: Mapped[dict] = mapped_column(JSONB_Type, default=dict, nullable=False)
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
    stamped_file_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    signature: Mapped[str | None] = mapped_column(Text, nullable=True)
    # T03 — Immutable credential snapshot frozen at approval time.
    # snapshot_version=1 means the fields below were certified by the institution.
    # NULL means the document was approved before this feature was introduced (legacy).
    credential_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    snapshot_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    verification_pin_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    custom_id_agreed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_modified_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    last_modified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    modification_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    student_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    holder_email: Mapped[str | None] = mapped_column(String(200), nullable=True, index=True)

    # Maker-checker for revocation: a registrar asks, an institution admin decides. While a request is open the
    # credential stays exactly as it was (still verifiable); it only changes when an admin approves.
    revoke_requested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoke_requested_by: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    revoke_request_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    # Soft-delete — DATA-03
    # When set, the document is logically deleted. All list/fetch queries MUST
    # include .filter(Document.deleted_at.is_(None)) to exclude deleted records.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    deleted_by: Mapped[str | None] = mapped_column(String(200), nullable=True)

    institution = relationship("Institution")
    creator = relationship("User", foreign_keys=[created_by])
    student = relationship("Student")
