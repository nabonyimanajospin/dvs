import csv
import io
import uuid
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
)
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_compliant_roles
from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.models.billing import InstitutionSubscription
from app.models.enums import SubscriptionStatus, UserRole
from app.models.template_generation_job import TemplateGenerationJob
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.template import TemplateResponse, TemplateUpdate
from app.services.billing_service import (
    TEMPLATE_ENTITLED_PLAN_SLUGS,
    evaluate_subscription_period,
)
from app.services.template_generation_service import process_template_bulk_job
from app.services.template_service import (
    create_template,
    get_template,
    get_templates,
    update_template_fields,
)

router = APIRouter()

TEMPLATE_PLAN_SLUGS = TEMPLATE_ENTITLED_PLAN_SLUGS
MAX_TEMPLATE_CSV_BYTES = 10 * 1024 * 1024
MAX_TEMPLATE_CSV_ROWS = 2_000
ALLOWED_QR_POSITIONS = frozenset({"bottom_right", "bottom_left", "top_right", "top_left"})

def require_template_entitlement(user: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)), db: Session = Depends(get_db)):
    """Enforce role, subscription status, and the institution's template plan entitlement."""
    if not user.institution_id:
        raise HTTPException(status_code=403, detail="Institution required")
        
    sub = db.query(InstitutionSubscription).options(joinedload(InstitutionSubscription.plan)).filter(
        InstitutionSubscription.institution_id == user.institution_id
    ).first()
    
    if not sub or not sub.plan:
        raise HTTPException(status_code=403, detail="No active subscription found")

    evaluate_subscription_period(db, sub)
    if (
        settings.BILLING_CHARGES_ENABLED
        and not sub.is_comped
        and sub.status != SubscriptionStatus.active
    ):
        raise HTTPException(status_code=402, detail="Your subscription is past due. Update billing to use template generation.")

    if sub.plan.slug not in TEMPLATE_PLAN_SLUGS:
        raise HTTPException(
            status_code=403,
            detail="Template generation is only available on the Growth and Institutional plans.",
        )
        
    return user


def read_template_csv(file: UploadFile) -> str:
    """Read a bounded UTF-8 CSV before enqueueing work; reject oversized batches early."""
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Must upload a CSV file")

    raw_content = file.file.read(MAX_TEMPLATE_CSV_BYTES + 1)
    if len(raw_content) > MAX_TEMPLATE_CSV_BYTES:
        raise HTTPException(status_code=413, detail="CSV file exceeds the 10 MB limit")
    try:
        content = raw_content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="CSV file must use UTF-8 encoding") from exc

    reader = csv.DictReader(io.StringIO(content))
    headers = reader.fieldnames or []
    normalized_headers = [header.strip() for header in headers]
    if not headers or any(not header for header in normalized_headers):
        raise HTTPException(status_code=400, detail="CSV file must include non-empty column headers")
    if len(set(normalized_headers)) != len(normalized_headers):
        raise HTTPException(status_code=400, detail="CSV file cannot contain duplicate column headers")

    row_count = sum(1 for _ in reader)
    if row_count == 0:
        raise HTTPException(status_code=400, detail="CSV file must include at least one data row")
    if row_count > MAX_TEMPLATE_CSV_ROWS:
        raise HTTPException(status_code=400, detail="CSV file cannot contain more than 2,000 data rows")
    return content


# Use "" (not "/") so collection URLs match /api/v1/templates with no trailing
# slash — same pattern as documents. A trailing-slash route forces Starlette to
# 307 to an absolute backend URL when proxied via Next.js rewrites, which drops
# same-origin cookies and surfaces as a false 401 in the browser.
@router.post("", response_model=ApiResponse[TemplateResponse])
def upload_template(
    name: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(require_template_entitlement),
    db: Session = Depends(get_db)
):
    """Upload a new template file (PDF/Image)"""
    res = create_template(db, user.institution_id, name, file)
    return success_response(data=res)


@router.get("", response_model=ApiResponse[list[TemplateResponse]])
def list_templates(
    user: User = Depends(require_template_entitlement),
    db: Session = Depends(get_db)
):
    """List all templates for the institution"""
    res = get_templates(db, user.institution_id)
    return success_response(data=res)


@router.get("/{template_id}", response_model=ApiResponse[TemplateResponse])
def read_template(
    template_id: UUID,
    user: User = Depends(require_template_entitlement),
    db: Session = Depends(get_db)
):
    """Get a specific template"""
    res = get_template(db, user.institution_id, template_id)
    return success_response(data=res)


@router.put("/{template_id}/fields", response_model=ApiResponse[TemplateResponse])
def save_template_fields(
    template_id: UUID,
    data: TemplateUpdate,
    user: User = Depends(require_template_entitlement),
    db: Session = Depends(get_db)
):
    """Save the field map for a template"""
    res = update_template_fields(db, user.institution_id, template_id, data)
    return success_response(data=res)


@router.post("/{template_id}/generate", response_model=ApiResponse[dict])
def generate_from_template(
    template_id: UUID,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    qr_position: str = Form("bottom_right"),
    user: User = Depends(require_template_entitlement),
    db: Session = Depends(get_db),
):
    """Upload a CSV and generate documents from a template"""
    if qr_position not in ALLOWED_QR_POSITIONS:
        raise HTTPException(status_code=400, detail="Invalid QR code placement")

    # Own-institution check before any job exists: a foreign or unknown template is a 404.
    get_template(db, user.institution_id, template_id)

    content = read_template_csv(file)

    # Refuse up front what cannot fit, like a saved batch does, so nothing is half-issued and then fails row by row.
    from app.services.billing_service import assert_batch_fits_plan
    from app.services.trial_service import check_batch_fits
    from app.services.user_access import get_effective_role

    if get_effective_role(db, user) == UserRole.institution_admin and user.institution is not None:
        row_count = sum(1 for _ in csv.DictReader(io.StringIO(content)))
        check_batch_fits(user.institution, row_count)
        assert_batch_fits_plan(db, user.institution_id, row_count)

    job_id = uuid.uuid4()
    job = TemplateGenerationJob(
        id=job_id,
        institution_id=user.institution_id,
        template_id=template_id,
        actor_user_id=user.id,
        status="processing",
        success_count=0,
        failed_count=0,
    )
    db.add(job)
    db.commit()

    background_tasks.add_task(
        process_template_bulk_job,
        user.id,
        template_id,
        content,
        job_id,
        qr_position,
    )

    return success_response(data={"job_id": str(job_id), "message": "Bulk generation started in the background."})


@router.get("/jobs/{job_id}", response_model=ApiResponse[dict])
def get_job_status(
    job_id: str,
    user: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
    db: Session = Depends(get_db),
):
    """Allow the owning institution to retrieve a job it already started."""
    try:
        parsed_id = uuid.UUID(job_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Job not found") from exc
    job = (
        db.query(TemplateGenerationJob)
        .filter(
            TemplateGenerationJob.id == parsed_id,
            TemplateGenerationJob.institution_id == user.institution_id,
        )
        .first()
    )
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    public_result = {
        "status": job.status,
        "success": job.success_count,
        "failed": job.failed_count,
    }
    if job.error:
        public_result["error"] = job.error
    row_errors = getattr(job, "row_errors", None)
    if row_errors:
        public_result["row_errors"] = row_errors
    return success_response(data=public_result)
