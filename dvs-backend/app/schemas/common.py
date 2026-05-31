from typing import Generic, TypeVar

from pydantic import BaseModel

T = TypeVar("T")


class ApiError(BaseModel):
    message: str
    code: str


class ApiResponse(BaseModel, Generic[T]):
    success: bool
    data: T | None = None
    error: ApiError | None = None
    request_id: str | None = None


class StatusResponse(BaseModel):
    status: str
    institution_id: str | None = None
    public_document_id: str | None = None
