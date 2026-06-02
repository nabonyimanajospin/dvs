from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
import re


class InstitutionCreate(BaseModel):
    name: str = Field(min_length=3, max_length=200)
    code: str = Field(min_length=2, max_length=10)
    official_email: EmailStr
    password: str = Field(min_length=8, max_length=128)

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


class InstitutionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    code: str
    official_email: EmailStr
    status: str
    created_at: datetime


class InstitutionUserOut(BaseModel):
    status: str
    email: EmailStr
    role: str
