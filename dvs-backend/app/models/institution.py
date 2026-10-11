import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Enum, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, JSONB_Type
from app.models.enums import InstitutionStatus


class Institution(Base):
    __tablename__ = "institutions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    code: Mapped[str] = mapped_column(String(20), unique=True, nullable=False)
    official_email: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    registration_number: Mapped[str | None] = mapped_column(String(100), nullable=True)
    phone_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    physical_address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    applicant_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    applicant_role: Mapped[str | None] = mapped_column(String(100), nullable=True)
    # What the applicant tells us so the super admin can judge the application
    institution_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    accreditation_body: Mapped[str | None] = mapped_column(String(150), nullable=True)
    accreditation_file_key: Mapped[str | None] = mapped_column(String(300), nullable=True)
    accreditation_file_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    accreditation_file_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    pending_password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    signing_private_key_pem: Mapped[str | None] = mapped_column(Text, nullable=True)
    signing_public_key_pem: Mapped[str | None] = mapped_column(Text, nullable=True)
    signing_key_created_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # T08 — Key lifecycle state.  NULL is treated as "active" for backward compatibility.
    # Valid values: "active" | "retired" | "revoked"
    signing_key_state: Mapped[str | None] = mapped_column(String(20), nullable=True, default="active")
    # Timestamp at which the key was retired or revoked; NULL when still active.
    signing_key_retired_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # T08 — Store historical public keys for legacy verification.
    retired_public_keys: Mapped[list] = mapped_column(JSONB_Type, default=list, nullable=False)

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
    default_qr_position: Mapped[str] = mapped_column(String(20), default="bottom_right", nullable=False)

    # Branding
    logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    website: Mapped[str | None] = mapped_column(String(255), nullable=True)
    allow_public_pdf: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Phase One Trial & Billing Extensions (Additive)
    trial_start_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    trial_end_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    trial_doc_quota: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    docs_issued_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    selected_tier: Mapped[str | None] = mapped_column(String(50), nullable=True)
    billing_status: Mapped[str] = mapped_column(String(30), default="trial", nullable=False)
    paid_status: Mapped[str] = mapped_column(String(30), default="unpaid", nullable=False)
    payment_method: Mapped[str | None] = mapped_column(String(50), nullable=True)
    momo_transaction_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    last_payment_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    trial_paused: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    trial_paused_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # Self-reported payment claim tracking (Additive)
    payment_claim_reference: Mapped[str | None] = mapped_column(String(100), nullable=True)
    payment_claim_interval: Mapped[str | None] = mapped_column(String(10), nullable=True)
    payment_claim_payer_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    payment_claim_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    payment_claim_submitted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    payment_confirmed_by_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, nullable=True)
    payment_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # 4-Item Verification Checklist & Admin Decision Note (Additive)
    reg_num_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    phone_independently_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    web_presence_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_domain_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    verification_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    more_info_request_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Plain-language note shown to verifiers while the institution is archived.
    archive_reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False
    )
