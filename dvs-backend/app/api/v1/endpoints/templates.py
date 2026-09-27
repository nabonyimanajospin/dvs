from typing import List
from uuid import UUID
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, BackgroundTasks
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.api.deps import require_compliant_roles
from app.core.responses import success_response
from app.schemas.common import ApiResponse
from app.schemas.template import TemplateCreate, TemplateUpdate, TemplateResponse
from app.services.template_service import create_template, get_templates, get_template, update_template_fields
from app.services.template_generation_service import process_template_bulk_job
from app.models.billing import InstitutionSubscription

router = APIRouter()

def require_pro_or_enterprise(user: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)), db: Session = Depends(get_db)):
    if not user.institution_id:
        raise HTTPException(status_code=403, detail="Institution required")
        
    sub = db.query(InstitutionSubscription).options(joinedload(InstitutionSubscription.plan)).filter(
        InstitutionSubscription.institution_id == user.institution_id
    ).first()
    
    if not sub or not sub.plan:
        raise HTTPException(status_code=403, detail="No active subscription found")
        
    if sub.plan.slug not in ["professional", "enterprise", "growth", "institutional"]:
        raise HTTPException(status_code=403, detail="Template generation is only available on Professional or Enterprise tiers.")
        
    return user


@router.post("/", response_model=ApiResponse[TemplateResponse])
def upload_template(
    name: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(require_pro_or_enterprise),
    db: Session = Depends(get_db)
):
    """Upload a new template file (PDF/Image)"""
    res = create_template(db, user.institution_id, name, file)
    return success_response(data=res)


@router.get("/", response_model=ApiResponse[List[TemplateResponse]])
def list_templates(
    user: User = Depends(require_pro_or_enterprise),
    db: Session = Depends(get_db)
):
    """List all templates for the institution"""
    res = get_templates(db, user.institution_id)
    return success_response(data=res)


@router.get("/{template_id}", response_model=ApiResponse[TemplateResponse])
def read_template(
    template_id: UUID,
    user: User = Depends(require_pro_or_enterprise),
    db: Session = Depends(get_db)
):
    """Get a specific template"""
    res = get_template(db, user.institution_id, template_id)
    return success_response(data=res)


@router.put("/{template_id}/fields", response_model=ApiResponse[TemplateResponse])
def save_template_fields(
    template_id: UUID,
    data: TemplateUpdate,
    user: User = Depends(require_pro_or_enterprise),
    db: Session = Depends(get_db)
):
    """Save the field map for a template"""
    res = update_template_fields(db, user.institution_id, template_id, data)
    return success_response(data=res)


# In-memory store for background job results (for MVP)
background_jobs = {}

@router.post("/{template_id}/generate", response_model=ApiResponse[dict])
def generate_from_template(
    template_id: UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    qr_position: str = Form("bottom_right"),
    user: User = Depends(require_pro_or_enterprise),
    db: Session = Depends(get_db)
):
    """Upload a CSV and generate documents from a template"""
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="Must upload a CSV file")
        
    content = file.file.read().decode("utf-8")
    job_id = str(uuid.uuid4())
    background_jobs[job_id] = {"status": "processing", "success": 0, "failed": 0, "details": []}
    
    background_tasks.add_task(process_template_bulk_job, db, user, template_id, content, background_jobs[job_id], qr_position)
    
    return success_response(data={"job_id": job_id, "message": "Bulk generation started in the background."})


@router.get("/jobs/{job_id}", response_model=ApiResponse[dict])
def get_job_status(
    job_id: str,
    user: User = Depends(require_pro_or_enterprise)
):
    """Check the status of a background generation job"""
    if job_id not in background_jobs:
        raise HTTPException(status_code=404, detail="Job not found")
    return success_response(data=background_jobs[job_id])
