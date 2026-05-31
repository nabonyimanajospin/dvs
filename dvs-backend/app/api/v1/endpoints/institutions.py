from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.core.responses import success_response
from app.core.database import get_db
from app.schemas.common import ApiResponse
from app.schemas.institution import InstitutionCreate, InstitutionOut
from app.services.institution_service import create_institution_request

router = APIRouter()


@router.post("/request", response_model=ApiResponse[InstitutionOut])
def request_institution(payload: InstitutionCreate, request: Request, db: Session = Depends(get_db)):
    row = create_institution_request(db, payload)
    return success_response(
        data={
            "id": str(row.id),
            "name": row.name,
            "code": row.code,
            "official_email": row.official_email,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )
