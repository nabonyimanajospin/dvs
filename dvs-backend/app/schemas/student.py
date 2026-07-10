from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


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
        if v and v > date.today():
            raise ValueError("Date of birth cannot be in the future")
        return v

    @field_validator("enrollment_year", "graduation_year")
    @classmethod
    def year_must_be_reasonable(cls, v: int | None) -> int | None:
        if v is None:
            return v
        current_year = date.today().year
        if v < 1900:
            raise ValueError("Year cannot be before 1900")
        if v > current_year + 10:
            raise ValueError(f"Year cannot be more than 10 years in the future. Current year is {current_year}")
        return v

    @model_validator(mode="after")
    def graduation_not_before_enrollment(self):
        if (
            self.enrollment_year is not None
            and self.graduation_year is not None
            and self.graduation_year < self.enrollment_year
        ):
            raise ValueError("Graduation year cannot be before enrollment year")
        return self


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
    created_at: datetime
