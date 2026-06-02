from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class StudentCreate(BaseModel):
    student_number: str = Field(min_length=1, max_length=80)
    full_name: str = Field(min_length=2, max_length=200)
    national_id: str | None = Field(default=None, max_length=80)
    date_of_birth: date | None = None
    email: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=30)
    program: str | None = Field(default=None, max_length=200)
    department: str | None = Field(default=None, max_length=120)
    level: str | None = Field(default=None, max_length=80)
    enrollment_year: int | None = None
    graduation_year: int | None = None


class AcademicRecordCreate(BaseModel):
    course_code: str | None = Field(default=None, max_length=30)
    course_name: str = Field(min_length=1, max_length=200)
    credits: int | None = None
    grade: str | None = Field(default=None, max_length=10)
    score: float | None = None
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
