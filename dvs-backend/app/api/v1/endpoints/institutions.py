from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.responses import success_response
from app.core.database import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.institution import InstitutionCreate, InstitutionOut
from app.services.audit import write_audit_log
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


@router.post("/agree-terms")
def agree_terms(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin)),
):
    from app.models.institution import Institution
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Institution not found")

    if inst.terms_agreed_at:
        return success_response(
            data={"status": "already_agreed"},
            request_id=getattr(request.state, "request_id", None),
        )

    client_ip = request.client.host if request.client else "unknown"
    inst.terms_agreed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    inst.terms_agreed_ip = client_ip
    write_audit_log(
        db,
        action="institution.terms_agreed",
        target_type="institution",
        target_id=str(inst.id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"ip": client_ip},
    )
    db.commit()
    return success_response(
        data={"status": "agreed"},
        request_id=getattr(request.state, "request_id", None),
    )
