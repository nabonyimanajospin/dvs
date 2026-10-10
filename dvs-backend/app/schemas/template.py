from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class TemplateField(BaseModel):
    name: str
    x: int
    y: int
    font: str
    size: int
    align: str
    color: str
    max_width: int


class TemplateCreate(BaseModel):
    name: str
    template_file_url: str


class TemplateUpdate(BaseModel):
    fields: list[TemplateField]


class TemplateResponse(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    template_file_url: str
    fields: list[TemplateField]
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
