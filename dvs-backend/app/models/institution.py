import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Enum, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base
from app.models.enums import InstitutionStatus


class Institution(Base):
    __tablename__ = "institutions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    official_email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    pending_password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    signing_private_key_pem: Mapped[str | None] = mapped_column(Text, nullable=True)
    signing_public_key_pem: Mapped[str | None] = mapped_column(Text, nullable=True)
    signing_key_created_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    terms_agreed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    terms_agreed_ip: Mapped[str | None] = mapped_column(String(80), nullable=True)
    status: Mapped[InstitutionStatus] = mapped_column(
        Enum(InstitutionStatus, name="institution_status"),
        default=InstitutionStatus.pending,
        nullable=False,
    )

    # Flexibility fields — control what sections appear in dashboard and verification
    has_students: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    has_courses: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    has_grades: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    holder_label: Mapped[str] = mapped_column(String(50), default="Student", nullable=False)
    default_evidence_type: Mapped[str] = mapped_column(String(30), default="full_transcript", nullable=False)

    # Branding
    logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    allow_public_pdf: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False
    )
