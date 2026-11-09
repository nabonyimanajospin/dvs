import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, ValidationInfo, field_validator


INSTITUTION_TYPES = (
    "University",
    "TVET institution",
    "Training centre",
    "Professional body",
    "Secondary school",
    "Other",
)


class InstitutionCreate(BaseModel):
    name: str = Field(min_length=3, max_length=200)
    code: str = Field(min_length=2, max_length=10)
    official_email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    institution_type: str = Field(min_length=2, max_length=50)
    registration_number: str = Field(min_length=2, max_length=100)
    accreditation_body: str = Field(min_length=2, max_length=150)
    phone_number: str = Field(min_length=5, max_length=50)
    physical_address: str = Field(min_length=3, max_length=255)
    website: str | None = Field(default=None, max_length=255)
    applicant_name: str = Field(min_length=2, max_length=150)
    applicant_role: str | None = Field(default=None, max_length=100)

    @field_validator("institution_type")
    @classmethod
    def known_institution_type(cls, v: str) -> str:
        if v.strip() not in INSTITUTION_TYPES:
            raise ValueError("Choose one of the listed institution types")
        return v.strip()

    @field_validator("website")
    @classmethod
    def website_must_be_a_web_address(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        if not v:
            return None
        if not re.match(r"^https?://[^\s/$.?#][^\s]*$", v, re.I):
            raise ValueError("The website must start with http:// or https://")
        return v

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


# Where an uploaded logo is served from (see institution_service.upload_institution_logo).
STORED_LOGO_PATH = re.compile(r"/assets/logos/[0-9A-Fa-f-]{8,64}\.(?:png|jpg|webp)")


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
    def validate_safe_url(cls, v: str | None, info: ValidationInfo) -> str | None:
        # None leaves the value as it is; an empty string clears it.
        if v is None:
            return None
        s = v.strip()
        if not s:
            return ""
        # A logo uploaded to DDVS is stored as a path on this server. Whether it is this institution's own file is
        # checked when the settings are saved.
        if info.field_name == "logo_url" and STORED_LOGO_PATH.fullmatch(s):
            return s
        lower = s.lower()
        if not (lower.startswith("http://") or lower.startswith("https://")):
            raise ValueError("URL must start with http:// or https://")
        return s



class InstitutionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    code: str
    # Plain text on the way OUT: it was checked when it came in, and a strict re-check here would turn one
    # odd stored address (for example a .test or .local one) into a server error for the whole response.
    official_email: str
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
    institution_type: str | None = None
    accreditation_body: str | None = None
    website: str | None = None
    has_accreditation_file: bool = False
    accreditation_file_name: str | None = None


class InstitutionUserOut(BaseModel):
    status: str
    # Plain text on the way OUT: it was checked when it came in, and a strict re-check here would turn one
    # odd stored address (for example a .test or .local one) into a server error for the whole response.
    email: str
    role: str
