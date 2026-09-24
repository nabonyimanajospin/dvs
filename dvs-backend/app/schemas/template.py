from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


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
    fields: List[TemplateField]


class TemplateResponse(BaseModel):
    id: UUID
    institution_id: UUID
    name: str
    template_file_url: str
    fields: List[TemplateField]
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)
