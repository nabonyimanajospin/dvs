from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class DocumentCreate(BaseModel):
    holder_name: str = Field(min_length=2, max_length=200)
    document_type: str = Field(min_length=2, max_length=20)
    department: str = Field(min_length=2, max_length=120)
    issue_year: int = Field(ge=1900, le=9999)
    grade_class: str | None = Field(default=None, max_length=80)

    @field_validator("issue_year")
    @classmethod
    def year_cannot_be_future(cls, v: int) -> int:
        from app.core.clock import local_today

        current_year = local_today().year
        if v > current_year:
            raise ValueError(f"Issue year cannot be in the future. Current year is {current_year}")
        return v

    @field_validator("holder_name", "department")
    @classmethod
    def must_not_be_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("This field cannot be blank")
        return v.strip()

    @field_validator("document_type")
    @classmethod
    def valid_document_type(cls, v: str) -> str:
        allowed = {"DEG", "TRN", "CRS", "LIC", "CRT"}
        upper = v.strip().upper()
        if upper not in allowed:
            raise ValueError(f"Document type must be one of: {', '.join(sorted(allowed))}")
        return upper


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    public_document_id: str
    holder_name: str
    document_type: str
    department: str
    issue_year: int
    grade_class: str | None = None
    status: str
    qr_code_path: str
    qr_public_url: str | None = None
    stamped_pdf_url: str | None = None
    has_source_file: bool | None = None
    verification_pin: str | None = None
    student_id: str | None = None
    created_at: datetime


class DocumentListItem(BaseModel):
    id: UUID
    public_document_id: str
    holder_name: str
    document_type: str
    department: str
    issue_year: int
    grade_class: str | None = None
    status: str
    created_at: datetime
    stamped_pdf_key: str | None = None
    has_source_file: bool | None = None
    revoke_requested: bool = False
    # Issued without an email or a PIN: the public sees it masked, and nobody can open the details.
    needs_holder_access: bool = False
    created_by_me: bool = False


class DocumentListPage(BaseModel):
    total: int
    limit: int
    offset: int
    items: list[DocumentListItem]


class AcademicRecordVerifyItem(BaseModel):
    course_code: str | None = None
    course_name: str
    credits: int | None = None
    grade: str | None = None
    score: float | None = None
    semester: str | None = None
    academic_year: str | None = None


class VerificationResponse(BaseModel):
    status: str
    reason: str | None = None
    public_document_id: str
    holder_name: str | None = None
    document_type: str | None = None
    department: str | None = None
    issue_year: int | None = None
    grade_class: str | None = None
    institution_code: str | None = None
    institution_name: str | None = None
    institution_logo_url: str | None = None
    institution_website: str | None = None
    institution_email: str | None = None
    holder_label: str | None = None
    stamped_pdf_url: str | None = None
    revoked_at: str | None = None
    expires_at: str | None = None
    signature_verified: bool | None = None
    created_at: str | None = None
    last_modified_at: str | None = None
    file_sha256: str | None = None
    # Evidence type and metadata
    evidence_type: str | None = None
    document_metadata: dict | None = None
    membership_status: str | None = None
    clearance_status: str | None = None
    # Confidence indicators
    has_pdf: bool | None = None
    has_academic_records: bool | None = None
    otp_available: bool | None = None
    pin_available: bool | None = None
    # Student fields — present when document is linked to a registered student
    student_id: str | None = None
    student_number: str | None = None
    student_program: str | None = None
    student_department: str | None = None
    student_level: str | None = None
    enrollment_year: int | None = None
    graduation_year: int | None = None
    academic_records: list[AcademicRecordVerifyItem] = []
    details_locked: bool | None = None
    archive_reason: str | None = None
    # REPLACED: the ID of the corrected document that now counts instead of this one.
    replaced_by: str | None = None
    # An uploaded file that names this document but is not the issued file (edited, or only re-saved).
    file_differs: bool | None = None
