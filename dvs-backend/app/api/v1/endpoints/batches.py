from __future__ import annotations

import re
from typing import Literal
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
)
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.responses import UTCJSONResponse
from app.api.deps import require_compliant_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.certificate_batch import BatchItem
from app.models.document import Document
from app.models.enums import UserRole
from app.models.user import User
from app.services.batch_limits import (
    BATCH_FILE_UPLOADS_PER_HOUR,
    BATCH_MAX_ZIP_BYTES,
    BATCH_RECIPIENT_UPLOADS_PER_HOUR,
    assert_batch_allowed,
)
from app.services.batch_service import (
    analyze_batch_job,
    batch_payload,
    cancel_batch,
    create_batch,
    list_batches,
    list_items,
    read_batch_file,
    register_batch,
    require_batch,
    save_files,
    save_recipients,
    update_batch,
    update_batch_item,
)
from app.services.batch_zip import inspect_loose_pdfs, inspect_zip
from app.services.bulk_download import (
    MAX_DOCUMENTS,
    build_print_pdf,
    print_file_name,
    build_zip_file,
    collect_stamped_pdfs,
    response_headers,
    stream_file,
)
from app.services.pdf_embed import POSITIONS, render_stamp_preview
from app.services.qr import generate_qr_bytes
from app.services.rate_limit import InMemoryRateLimiter

router = APIRouter()

_WRITE = require_compliant_roles(UserRole.institution_admin, UserRole.registrar)
_READ = require_compliant_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor)
_recipient_uploads = InMemoryRateLimiter(max_requests=BATCH_RECIPIENT_UPLOADS_PER_HOUR, window_seconds=3600)
_file_uploads = InMemoryRateLimiter(max_requests=BATCH_FILE_UPLOADS_PER_HOUR, window_seconds=3600)


def _gate(db: Session, actor: User) -> None:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="User must belong to an institution")
    assert_batch_allowed(db, actor.institution_id)


def _limit_upload(limiter: InMemoryRateLimiter, institution_id, kind: str, cap: int) -> None:
    if not limiter.allow_request(f"batch-{kind}:{institution_id}"):
        raise HTTPException(status_code=429, detail=f"Too many {kind} uploads. The limit is {cap} per hour.")


class BatchCreateRequest(BaseModel):
    name: str
    default_document_type: str
    default_department: str = ""
    default_issue_year: int | None = None
    default_grade_class: str | None = None
    default_evidence_type: str | None = None
    notify_holders: bool = True


class BatchUpdateRequest(BaseModel):
    expected_version: int | None = None
    name: str | None = None
    default_document_type: str | None = None
    default_department: str | None = None
    default_issue_year: int | None = None
    default_grade_class: str | None = None
    default_evidence_type: str | None = None
    notify_holders: bool | None = None


def _request_id(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


@router.post("")
def create_batch_endpoint(
    body: BatchCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    batch = create_batch(
        db,
        actor,
        name=body.name,
        default_document_type=body.default_document_type,
        default_department=body.default_department,
        default_issue_year=body.default_issue_year,
        default_grade_class=body.default_grade_class,
        default_evidence_type=body.default_evidence_type,
        notify_holders=body.notify_holders,
    )
    return success_response(batch_payload(db, batch), request_id=_request_id(request))


@router.get("")
def list_batches_endpoint(
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    _gate(db, actor)
    return success_response({"batches": list_batches(db, actor.institution_id)}, request_id=_request_id(request))


@router.get("/{batch_id}")
def get_batch_endpoint(
    batch_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    return success_response(batch_payload(db, batch), request_id=_request_id(request))


@router.patch("/{batch_id}")
def update_batch_endpoint(
    batch_id: UUID,
    body: BatchUpdateRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    rerun = update_batch(db, batch, actor, body.model_dump(exclude_unset=True), body.expected_version)
    if rerun:
        background_tasks.add_task(analyze_batch_job, str(batch.id), str(actor.id))
    db.refresh(batch)
    return success_response(batch_payload(db, batch), request_id=_request_id(request))


@router.post("/{batch_id}/cancel")
def cancel_batch_endpoint(
    batch_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    cancel_batch(db, batch, actor)
    return success_response(batch_payload(db, batch), request_id=_request_id(request))


@router.post("/{batch_id}/recipients")
def upload_recipients_endpoint(
    batch_id: UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile | None = File(None),
    student_ids: str = Form(""),
    expected_version: int | None = Form(None),
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    _limit_upload(_recipient_uploads, actor.institution_id, "recipient", BATCH_RECIPIENT_UPLOADS_PER_HOUR)
    batch = require_batch(db, batch_id, actor.institution_id)
    raw = None
    if file is not None:
        raw = file.file.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="The recipient file is larger than 2 MB.")
    ids: list[UUID] = []
    for part in (student_ids or "").split(","):
        part = part.strip()
        if not part:
            continue
        try:
            ids.append(UUID(part))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="A student id is not valid.") from exc
    if raw is None and not ids:
        raise HTTPException(status_code=400, detail="Upload a recipient file or choose students from the register.")
    result = save_recipients(db, batch, actor, csv_bytes=raw, student_ids=ids, expected_version=expected_version)
    if result["analysis_started"]:
        background_tasks.add_task(analyze_batch_job, str(batch.id), str(actor.id))
    return success_response(result, request_id=_request_id(request))


@router.post("/{batch_id}/files")
async def upload_files_endpoint(
    batch_id: UUID,
    request: Request,
    background_tasks: BackgroundTasks,
    files: list[UploadFile] = File(...),
    expected_version: int | None = Form(None),
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    _limit_upload(_file_uploads, actor.institution_id, "file", BATCH_FILE_UPLOADS_PER_HOUR)
    batch = require_batch(db, batch_id, actor.institution_id)
    if not files:
        raise HTTPException(status_code=400, detail="Choose at least one PDF or a ZIP.")
    payloads: list[tuple[str, bytes]] = []
    for upload in files:
        data = await upload.read()
        if len(data) > BATCH_MAX_ZIP_BYTES:
            raise HTTPException(status_code=413, detail="The upload is larger than 200 MB.")
        payloads.append((upload.filename or "certificate.pdf", data))
    if len(payloads) == 1 and payloads[0][0].lower().endswith(".zip"):
        report = inspect_zip(payloads[0][1])
    elif any(name.lower().endswith(".zip") for name, _ in payloads):
        raise HTTPException(status_code=400, detail="Upload either one ZIP or the PDF files, not both.")
    else:
        report = inspect_loose_pdfs(payloads)
    result = save_files(db, batch, actor, report, expected_version=expected_version)
    if result["analysis_started"]:
        background_tasks.add_task(analyze_batch_job, str(batch.id), str(actor.id))
    status = 202 if result["analysis_started"] else 200
    return UTCJSONResponse(status_code=status, content=success_response(result, request_id=_request_id(request)))


@router.get("/{batch_id}/items")
def list_items_endpoint(
    batch_id: UUID,
    request: Request,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    status: str | None = Query(None),
    q: str | None = Query(None),
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    return success_response(
        list_items(db, batch, limit, offset, status_filter=status, q=q),
        request_id=_request_id(request),
    )


@router.get("/{batch_id}/files/{file_id}")
def preview_file_endpoint(
    batch_id: UUID,
    file_id: UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    filename, data = read_batch_file(db, batch, file_id)
    safe = filename.replace('"', "")
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{safe}"'},
    )


@router.get("/{batch_id}/files/{file_id}/stamp-preview")
def stamp_preview_endpoint(
    batch_id: UUID,
    file_id: UUID,
    position: str = "bottom_right",
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    """The uploaded document with a clearly marked SIMULATION of the QR stamp in the chosen corner."""
    _gate(db, actor)
    chosen = position.strip().lower()
    if chosen not in POSITIONS:
        raise HTTPException(status_code=400, detail="Choose a corner: " + ", ".join(POSITIONS) + ".")
    batch = require_batch(db, batch_id, actor.institution_id)
    _filename, data = read_batch_file(db, batch, file_id)
    try:
        preview = render_stamp_preview(data, generate_qr_bytes("PREVIEW"), chosen)
    except Exception as exc:
        raise HTTPException(status_code=422, detail="This file could not be previewed.") from exc
    return Response(
        content=preview,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="stamp-preview.pdf"', "Cache-Control": "no-store"},
    )


class ItemUpdateRequest(BaseModel):
    recipient_id: UUID | None = None
    student_id: UUID | None = None  # anyone on the register, also when they are not on this batch's list
    document_type: str | None = None
    match_status: str | None = None
    department: str | None = None
    grade_class: str | None = None
    issue_year: int | None = None
    evidence_type: str | None = None


class BatchRegisterRequest(BaseModel):
    terms_agreed: bool = True
    # An unknown corner is an error, not a silent switch to bottom_right.
    qr_position: Literal["top_left", "top_right", "bottom_left", "bottom_right"] = "bottom_right"
    create_pins: bool = False  # a PIN, returned once, for each person without an email


@router.patch("/{batch_id}/items/{item_id}")
def update_item_endpoint(
    batch_id: UUID,
    item_id: UUID,
    body: ItemUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    result = update_batch_item(db, batch, item_id, actor, body.model_dump(exclude_unset=True))
    return success_response(result, request_id=_request_id(request))


@router.post("/{batch_id}/register")
def register_batch_endpoint(
    batch_id: UUID,
    body: BatchRegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(_WRITE),
):
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    result = register_batch(
        db,
        batch,
        actor,
        terms_agreed=body.terms_agreed,
        qr_position=body.qr_position,
        create_pins=body.create_pins,
    )
    return success_response(result, request_id=_request_id(request))


def _batch_documents(db: Session, batch, actor: User) -> list[Document]:
    items = (
        db.query(BatchItem)
        .filter(
            BatchItem.batch_id == batch.id,
            BatchItem.institution_id == batch.institution_id,
            BatchItem.registered_document_id.isnot(None),
        )
        .all()
    )
    if not items:
        raise HTTPException(status_code=400, detail="No registered documents found in this batch to download.")
    docs = (
        db.query(Document)
        .filter(
            Document.id.in_([item.registered_document_id for item in items]),
            Document.institution_id == actor.institution_id,
            Document.deleted_at.is_(None),
        )
        .all()
    )
    if not docs:
        raise HTTPException(status_code=404, detail="No document records found for this batch.")
    if len(docs) > MAX_DOCUMENTS:
        raise HTTPException(status_code=413, detail=f"Download at most {MAX_DOCUMENTS} documents at a time.")
    return docs


def _audit_batch_download(db: Session, batch, actor: User, action: str, documents: int) -> None:
    """Record a batch download and save it now, before the file streams out."""
    from app.services.batch_service import _audit

    _audit(db, action, batch, actor, {"documents": documents})
    db.commit()


def _safe_batch_name(batch) -> str:
    return re.sub(r"[^a-zA-Z0-9_-]", "_", batch.name or "batch")


@router.get("/{batch_id}/download-zip")
def download_batch_stamped_zip(
    batch_id: UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    """Every issued document of the batch as a ZIP. Anything that cannot be included is listed inside it."""
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    collected = collect_stamped_pdfs(db, _batch_documents(db, batch, actor), actor.institution_id)
    _audit_batch_download(db, batch, actor, "batch.download_zip", len(collected))
    archive, size = build_zip_file(collected)
    headers = response_headers(collected, f"{_safe_batch_name(batch)}_stamped_documents.zip")
    headers["Content-Length"] = str(size)
    return StreamingResponse(stream_file(archive), media_type="application/zip", headers=headers)


@router.get("/{batch_id}/download-print")
def download_batch_print_pdf(
    batch_id: UUID,
    db: Session = Depends(get_db),
    actor: User = Depends(_READ),
):
    """Every issued document of the batch in ONE PDF, sorted by holder name, ready to print."""
    _gate(db, actor)
    batch = require_batch(db, batch_id, actor.institution_id)
    collected = collect_stamped_pdfs(db, _batch_documents(db, batch, actor), actor.institution_id)
    _audit_batch_download(db, batch, actor, "batch.download_print", len(collected))
    return Response(
        content=build_print_pdf(collected),
        media_type="application/pdf",
        headers=response_headers(collected, print_file_name(collected, f"{_safe_batch_name(batch)}_to_print.pdf")),
    )
