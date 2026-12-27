from datetime import date, datetime
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

from app.core.clock import local_today

MIN_ACADEMIC_YEAR = 1900
MAX_ENROLLMENT_YEARS_AHEAD = 1
MAX_GRADUATION_YEARS_AHEAD = 10


def validate_enrollment_year_value(year: int) -> int:
    current_year = local_today().year
    if year < MIN_ACADEMIC_YEAR:
        raise ValueError("Enrollment year cannot be before 1900")
    max_year = current_year + MAX_ENROLLMENT_YEARS_AHEAD
    if year > max_year:
        raise ValueError(
            f"Enrollment year cannot be more than one year in the future (maximum {max_year})"
        )
    return year


def validate_graduation_year_value(year: int) -> int:
    current_year = local_today().year
    if year < MIN_ACADEMIC_YEAR:
        raise ValueError("Graduation year cannot be before 1900")
    if year > current_year + MAX_GRADUATION_YEARS_AHEAD:
        raise ValueError(
            f"Graduation year cannot be more than {MAX_GRADUATION_YEARS_AHEAD} years in the future"
        )
    return year


class StudentCreate(BaseModel):
    student_number: str = Field(min_length=1, max_length=80)
    full_name: str = Field(min_length=2, max_length=200)
    national_id: str | None = Field(default=None, max_length=80)
    date_of_birth: date | None = None
    email: EmailStr | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    program: str | None = Field(default=None, max_length=200)
    department: str | None = Field(default=None, max_length=120)
    level: str | None = Field(default=None, max_length=80)
    enrollment_year: int | None = None
    graduation_year: int | None = None

    @field_validator("date_of_birth")
    @classmethod
    def birth_date_cannot_be_future(cls, v: date | None) -> date | None:
        if v and v > local_today():
            raise ValueError("Date of birth cannot be in the future")
        return v

    @field_validator("enrollment_year")
    @classmethod
    def enrollment_year_must_be_reasonable(cls, v: int | None) -> int | None:
        if v is None:
            return v
        return validate_enrollment_year_value(v)

    @field_validator("graduation_year")
    @classmethod
    def graduation_year_must_be_reasonable(cls, v: int | None) -> int | None:
        if v is None:
            return v
        return validate_graduation_year_value(v)

    @model_validator(mode="after")
    def graduation_not_before_enrollment(self):
        if (
            self.enrollment_year is not None
            and self.graduation_year is not None
            and self.graduation_year < self.enrollment_year
        ):
            raise ValueError("Graduation year cannot be before enrollment year")
        return self



class StudentRegister(StudentCreate):
    """Registering one student from the form: name, course, level and email are required.

    The student number is optional; when it is left blank the system numbers the student itself.
    """

    student_number: str | None = Field(default=None, max_length=80)
    email: EmailStr = Field(max_length=200)
    program: str = Field(min_length=2, max_length=200)
    level: str = Field(min_length=2, max_length=80)

    @field_validator("student_number")
    @classmethod
    def blank_number_means_automatic(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        return v or None

class AcademicRecordCreate(BaseModel):
    course_code: str | None = Field(default=None, max_length=30)
    course_name: str = Field(min_length=1, max_length=200)
    credits: int | None = Field(default=None, ge=0, le=100)
    grade: str | None = Field(default=None, max_length=10)
    score: float | None = Field(default=None, ge=0, le=100)
    semester: str | None = Field(default=None, max_length=30)
    academic_year: str | None = Field(default=None, max_length=20)


class AcademicRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    course_code: str | None
    course_name: str
    credits: int | None
    grade: str | None
    score: float | None
    semester: str | None
    academic_year: str | None
    created_at: datetime


class StudentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    student_number: str
    full_name: str
    national_id: str | None
    date_of_birth: date | None
    email: str | None
    phone: str | None
    program: str | None
    department: str | None
    level: str | None
    enrollment_year: int | None
    graduation_year: int | None
    created_at: datetime
    academic_records: list[AcademicRecordOut] = []


class StudentListItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    student_number: str
    full_name: str
    program: str | None
    department: str | None
    level: str | None
    enrollment_year: int | None
    graduation_year: int | None
    # Whether a one-time code can reach this person; registration asks for a PIN when it cannot.
    has_email: bool = False
    created_at: datetime


class StudentWorkspaceProfile(BaseModel):
    id: UUID
    student_number: str
    full_name: str
    national_id: str | None
    email: str | None
    phone: str | None
    date_of_birth: date | None
    program: str | None
    department: str | None
    level: str | None
    enrollment_year: int | None
    graduation_year: int | None

class WorkspaceIssuedDocument(BaseModel):
    id: UUID
    public_document_id: str
    document_type: str
    status: str
    issue_year: int
    grade_class: str | None
    registered_at: datetime
    pdf_url: str | None
    department: str

class StudentWorkspaceOut(BaseModel):
    profile: StudentWorkspaceProfile
    academic_records: list[AcademicRecordOut]
    issued_documents: list[WorkspaceIssuedDocument]
