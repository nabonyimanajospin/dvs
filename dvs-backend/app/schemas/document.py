from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class DocumentCreate(BaseModel):
    holder_name: str = Field(min_length=2, max_length=200)
    document_type: str = Field(min_length=2, max_length=20)
    department: str = Field(min_length=2, max_length=120)
    issue_year: int = Field(ge=1900, le=9999)
    grade_class: str | None = Field(default=None, max_length=80)

    @field_validator("issue_year")
    @classmethod
    def year_cannot_be_future(cls, v: int) -> int:
        from datetime import date
        current_year = date.today().year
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
    created_at: datetime

    class Config:
        from_attributes = True


class DocumentListItem(BaseModel):
    id: UUID
    public_document_id: str
    holder_name: str
    document_type: str
    issue_year: int
    grade_class: str | None = None
    status: str
    created_at: datetime
    stamped_pdf_key: str | None = None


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
    stamped_pdf_url: str | None = None
    revoked_at: str | None = None
    expires_at: str | None = None
    signature_verified: bool | None = None
    created_at: str | None = None
    last_modified_at: str | None = None
