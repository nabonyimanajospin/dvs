from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


class AnnouncementCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=10, max_length=5000)
    expires_at: AwareDatetime | None = None
    severity: Literal["info", "warning", "critical"] = "info"
    audience: Literal["institutions", "public", "all"] = "institutions"


class SupportViewRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    reason: str = Field(min_length=10, max_length=500)
