import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class InstitutionCreate(BaseModel):
    name: str = Field(min_length=3, max_length=200)
    code: str = Field(min_length=2, max_length=10)
    official_email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    registration_number: str | None = Field(default=None, max_length=100)
    phone_number: str | None = Field(default=None, max_length=50)
    physical_address: str | None = Field(default=None, max_length=255)
    applicant_name: str | None = Field(default=None, max_length=150)
    applicant_role: str | None = Field(default=None, max_length=100)

    @field_validator("code")
    @classmethod
    def code_must_be_alphanumeric(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not re.match(r"^[A-Z0-9]+$", cleaned):
            raise ValueError("Institution code must contain only letters and numbers")
        return cleaned

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Institution name cannot be blank")
        return v.strip()


class InstitutionSettingsUpdate(BaseModel):
    """All fields optional — PATCH semantics, only provided fields are updated."""
    has_students: bool | None = None
    has_courses: bool | None = None
    has_grades: bool | None = None
    holder_label: str | None = Field(default=None, max_length=50)
    default_evidence_type: str | None = Field(default=None, max_length=30)
    default_qr_position: str | None = Field(default=None, max_length=20)
    logo_url: str | None = Field(default=None, max_length=500)
    website: str | None = Field(default=None, max_length=255)
    allow_public_pdf: bool | None = None

    @field_validator("default_qr_position")
    @classmethod
    def valid_qr_position(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"bottom_left", "bottom_right", "top_left", "top_right"}
        if v.strip().lower() not in allowed:
            raise ValueError(f"default_qr_position must be one of: {', '.join(sorted(allowed))}")
        return v.strip().lower()

    @field_validator("default_evidence_type")
    @classmethod
    def valid_evidence_type(cls, v: str | None) -> str | None:
        if v is None:
            return v
        allowed = {"full_transcript", "training_record", "completion", "attendance", "membership", "clearance", "none"}
        if v.strip() not in allowed:
            raise ValueError(f"evidence_type must be one of: {', '.join(sorted(allowed))}")
        return v.strip()

    @field_validator("holder_label")
    @classmethod
    def not_blank(cls, v: str | None) -> str | None:
        if v is not None and not v.strip():
            raise ValueError("holder_label cannot be blank")
        return v.strip() if v else v

    @field_validator("logo_url", "website")
    @classmethod
    def validate_safe_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        s = v.strip()
        if not s:
            return None
        lower = s.lower()
        if not (lower.startswith("http://") or lower.startswith("https://")):
            raise ValueError("URL must start with http:// or https://")
        return s



class InstitutionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    code: str
    official_email: EmailStr
    status: str
    created_at: datetime


class InstitutionAdminOut(InstitutionOut):
    """Super-admin-only view: adds the original registration details.

    Kept separate from InstitutionOut because that model is also returned by the
    public POST /institutions/request, which must not echo applicant PII.
    """

    registration_number: str | None = None
    phone_number: str | None = None
    physical_address: str | None = None
    applicant_name: str | None = None
    applicant_role: str | None = None


class InstitutionUserOut(BaseModel):
    status: str
    email: EmailStr
    role: str
