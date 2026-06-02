from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.responses import success_response
from app.core.database import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.institution import InstitutionCreate, InstitutionOut, InstitutionSettingsUpdate
from app.services.audit import write_audit_log
from app.services.institution_service import create_institution_request, update_institution_settings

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


@router.get("/settings")
def get_institution_settings(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin)),
):
    from app.models.institution import Institution
    from fastapi import HTTPException
    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "official_email": inst.official_email,
            "has_students": inst.has_students,
            "has_courses": inst.has_courses,
            "has_grades": inst.has_grades,
            "holder_label": inst.holder_label,
            "default_evidence_type": inst.default_evidence_type,
            "logo_url": inst.logo_url,
            "website": inst.website,
            "allow_public_pdf": inst.allow_public_pdf,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.patch("/settings")
def patch_institution_settings(
    payload: InstitutionSettingsUpdate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin)),
):
    inst = update_institution_settings(db=db, actor=actor, payload=payload)
    return success_response(
        data={
            "id": str(inst.id),
            "name": inst.name,
            "code": inst.code,
            "has_students": inst.has_students,
            "has_courses": inst.has_courses,
            "has_grades": inst.has_grades,
            "holder_label": inst.holder_label,
            "default_evidence_type": inst.default_evidence_type,
            "logo_url": inst.logo_url,
            "website": inst.website,
            "allow_public_pdf": inst.allow_public_pdf,
        },
        request_id=getattr(request.state, "request_id", None),
    )
