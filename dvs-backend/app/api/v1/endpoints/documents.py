import csv
import io

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import require_roles, get_current_user
from app.core.responses import success_response
from app.core.database import get_db
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.common import ApiResponse, StatusResponse
from app.schemas.document import DocumentListItem, DocumentOut
from app.services.document_service import (
    create_document_record,
    dispute_document_record,
    list_documents_for_actor,
    revoke_document_record,
)

router = APIRouter()

REQUIRED_COLUMNS = {"holder_name", "document_type", "department", "issue_year"}


@router.get("", response_model=ApiResponse[list[DocumentListItem]])
def list_documents(
    request: Request,
    search: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)),
):
    from app.models.document import Document
    query = db.query(Document).filter(Document.institution_id == actor.institution_id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            Document.holder_name.ilike(term) |
            Document.department.ilike(term) |
            Document.document_type.ilike(term) |
            Document.public_document_id.ilike(term)
        )
    rows = query.order_by(Document.created_at.desc()).all()
    data = [
        {
            "id": str(row.id),
            "public_document_id": row.public_document_id,
            "holder_name": row.holder_name,
            "document_type": row.document_type,
            "issue_year": row.issue_year,
            "grade_class": row.grade_class,
            "status": row.status.value,
            "created_at": row.created_at.isoformat(),
            "stamped_pdf_key": row.stamped_pdf_key,
        }
        for row in rows
    ]
    return success_response(data=data, request_id=getattr(request.state, "request_id", None))


@router.post("", response_model=ApiResponse[DocumentOut])
def create_document(
    request: Request,
    holder_name: str = Form(...),
    document_type: str = Form(...),
    department: str = Form(...),
    issue_year: int = Form(...),
    grade_class: str | None = Form(default=None),
    source_file: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    row = create_document_record(
        db=db,
        actor=actor,
        holder_name=holder_name,
        document_type=document_type,
        department=department,
        issue_year=issue_year,
        grade_class=grade_class,
        source_file=source_file,
    )
    return success_response(
        data={
            "id": str(row.id),
            "public_document_id": row.public_document_id,
            "holder_name": row.holder_name,
            "document_type": row.document_type,
            "department": row.department,
            "issue_year": row.issue_year,
            "grade_class": row.grade_class,
            "status": row.status.value,
            "qr_code_path": row.qr_code_path,
            "qr_public_url": f"/assets/qr/{row.qr_code_path}",
            "stamped_pdf_url": f"/assets/stamped/{row.stamped_pdf_key}" if row.stamped_pdf_key else None,
            "created_at": row.created_at.isoformat(),
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/bulk/template")
def download_csv_template():
    """Download a CSV template for bulk document registration. No auth required."""
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["holder_name", "document_type", "department", "issue_year", "grade_class"])
    writer.writerow(["Jean Pierre Habimana", "DEG", "Computer Science", "2026", "First Class Honors"])
    writer.writerow(["Marie Claire Uwase", "TRN", "Data Science", "2026", ""])
    writer.writerow(["Eric Nshimiyimana", "CRT", "Cybersecurity", "2025", "Distinction"])
    output.seek(0)
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=dvs_bulk_template.csv"},
    )


@router.post("/bulk")
def bulk_register_documents(
    request: Request,
    csv_file: UploadFile = File(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Register multiple documents from a CSV file."""
    content = csv_file.file.read().decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(content))

    if not reader.fieldnames:
        return success_response(
            data={"registered": [], "failed": [{"row": 0, "error": "CSV file is empty or has no headers"}]},
            request_id=getattr(request.state, "request_id", None),
        )

    missing = REQUIRED_COLUMNS - {f.strip().lower() for f in reader.fieldnames}
    if missing:
        return success_response(
            data={"registered": [], "failed": [{"row": 0, "error": f"Missing required columns: {', '.join(missing)}"}]},
            request_id=getattr(request.state, "request_id", None),
        )

    registered = []
    failed = []

    for i, raw_row in enumerate(reader, start=1):
        row = {k.strip().lower(): v.strip() for k, v in raw_row.items()}
        holder_name   = row.get("holder_name", "")
        document_type = row.get("document_type", "")
        department    = row.get("department", "")
        issue_year_str = row.get("issue_year", "")
        grade_class   = row.get("grade_class") or None

        if not holder_name:
            failed.append({"row": i, "error": "holder_name is required"})
            continue
        if not document_type:
            failed.append({"row": i, "error": "document_type is required"})
            continue
        if not department:
            failed.append({"row": i, "error": "department is required"})
            continue
        if not issue_year_str.isdigit():
            failed.append({"row": i, "error": f"issue_year must be a number, got '{issue_year_str}'"})
            continue

        issue_year = int(issue_year_str)
        if not (1980 <= issue_year <= 2100):
            failed.append({"row": i, "error": f"issue_year {issue_year} is out of range (1980–2100)"})
            continue

        try:
            doc = create_document_record(
                db=db,
                actor=actor,
                holder_name=holder_name,
                document_type=document_type,
                department=department,
                issue_year=issue_year,
                grade_class=grade_class,
                source_file=None,
            )
            registered.append({
                "row": i,
                "holder_name": doc.holder_name,
                "document_type": doc.document_type,
                "department": doc.department,
                "issue_year": doc.issue_year,
                "grade_class": doc.grade_class,
                "public_document_id": doc.public_document_id,
                "qr_public_url": f"/assets/qr/{doc.qr_code_path}",
            })
        except HTTPException as e:
            # Make error messages human friendly
            detail = e.detail
            if "already exists" in detail:
                parts = detail.split("Document ID:")
                existing_id = parts[1].strip() if len(parts) > 1 else ""
                friendly = f"Already registered"
                if existing_id:
                    friendly += f" — existing ID: {existing_id}"
            else:
                friendly = detail
            failed.append({"row": i, "error": friendly})
        except Exception as e:
            failed.append({"row": i, "error": str(e)})

    return success_response(
        data={
            "total": len(registered) + len(failed),
            "registered_count": len(registered),
            "failed_count": len(failed),
            "registered": registered,
            "failed": failed,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/{public_document_id}/download")
def download_stamped_pdf(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    import re
    from fastapi.responses import FileResponse
    from pathlib import Path
    from app.core.config import settings
    if not re.match(r'^[A-Za-z0-9\-_]+$', public_document_id):
        raise HTTPException(status_code=400, detail="Invalid document ID")
    row = db.query(__import__('app.models.document', fromlist=['Document']).Document).filter_by(
        public_document_id=public_document_id,
        institution_id=actor.institution_id
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document not found")
    if not row.stamped_pdf_key:
        raise HTTPException(status_code=404, detail="No stamped PDF available for this document")
    storage_dir = Path(settings.STAMPED_DIR).resolve()
    file_path = (storage_dir / row.stamped_pdf_key).resolve()
    if not str(file_path).startswith(str(storage_dir)):
        raise HTTPException(status_code=400, detail="Invalid file path")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Stamped PDF file not found on server")
    return FileResponse(
        path=str(file_path),
        media_type="application/pdf",
        filename=f"{public_document_id}_verified.pdf"
    )


@router.post("/{public_document_id}/revoke", response_model=ApiResponse[StatusResponse])
def revoke_document(
    public_document_id: str,
    request: Request,
    reason: str = Form(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    row = revoke_document_record(db=db, actor=actor, public_document_id=public_document_id, reason=reason)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{public_document_id}/dispute", response_model=ApiResponse[StatusResponse])
def dispute_document(
    public_document_id: str,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    row = dispute_document_record(db=db, public_document_id=public_document_id)
    return success_response(
        data={"status": row.status.value, "public_document_id": row.public_document_id},
        request_id=getattr(request.state, "request_id", None),
    )
