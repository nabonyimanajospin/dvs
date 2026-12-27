"""Bulk document registration: CSV metadata + ZIP of PDFs matched by pdf_filename."""

from __future__ import annotations

import csv
import io
import logging
import uuid
import zipfile
import zlib
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from email_validator import EmailNotValidError, validate_email
from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session
from starlette.datastructures import Headers

from app.core.clock import local_today
from app.core.config import settings
from app.models.enums import UserRole
from app.models.student import Student
from app.models.user import User
from app.services import upload_validation
from app.services.document_service import create_document_record
from app.services.holder_access import hash_pin, new_pin
from app.services.image_pdf import image_to_pdf
from app.services.email_service import build_bulk_pending_approval_admin_notice
from app.services.outbox_service import queue_email_after_commit
from app.services.storage import storage

REQUIRED_COLUMNS = {
    "holder_name",
    "document_type",
    "holder_email",
    "pdf_filename",
    "qr_position",
}
OPTIONAL_COLUMNS = {
    "department",
    "issue_year",
    "grade_class",
    "custom_id",
    "evidence_type",
    "student_number",
}
ALLOWED_DOCUMENT_TYPES = {"DEG", "TRN", "CRS", "LIC", "CRT"}
DOCUMENT_TYPE_ALIASES = {
    "DEG": "DEG",
    "DEGREE": "DEG",
    "BACHELOR": "DEG",
    "MASTER": "DEG",
    "DOCTORATE": "DEG",
    "PHD": "DEG",
    "TRN": "TRN",
    "TRANSCRIPT": "TRN",
    "ACADEMIC TRANSCRIPT": "TRN",
    "CRS": "CRS",
    "COURSE": "CRS",
    "COURSE CERTIFICATE": "CRS",
    "LIC": "LIC",
    "LICENCE": "LIC",
    "LICENSE": "LIC",
    "CRT": "CRT",
    "CERTIFICATE": "CRT",
    "DIPLOMA": "CRT",
    "DIP": "CRT",
}
ALLOWED_QR_POSITIONS = {"top_left", "top_right", "bottom_left", "bottom_right"}
MAX_BULK_ROWS = 200
MAX_BULK_CSV_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_ZIP_BYTES = 100 * 1024 * 1024  # 100 MB
logger = logging.getLogger(__name__)


def _cleanup_storage_artifacts(keys: list[str]) -> None:
    if not keys:
        return
    backend = storage()
    for key in keys:
        try:
            backend.delete(key)
        except Exception as exc:
            logger.error("Unable to remove staged bulk document object (%s)", type(exc).__name__)


def bulk_result(total: int, registered: list[dict], failed: list[dict], matched_students: int = 0, new_students: int = 0) -> dict:
    return {
        "total": total,
        "registered_count": len(registered),
        "failed_count": len(failed),
        "registered": registered,
        "failed": failed,
        "matched_students": matched_students,
        "new_students": new_students,
    }


def sanitize_csv_cell(value: str) -> str:
    """Neutralize spreadsheet formula injection characters (=, +, -, @, \\t, \\r)."""
    if not value:
        return ""
    if value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + value
    return value


def friendly_bulk_error(detail: object) -> str:
    message = str(detail)
    if "already exists" not in message:
        return sanitize_csv_cell(message)
    parts = message.split("Document ID:")
    existing_id = parts[1].strip() if len(parts) > 1 else ""
    if not existing_id:
        return "Already registered"
    return sanitize_csv_cell(f"Already registered - existing ID: {existing_id}")



def _normalize_optional_email(value: str | None) -> str | None:
    if not value or not value.strip():
        return None
    try:
        return validate_email(value.strip(), check_deliverability=False).normalized.lower()
    except EmailNotValidError as exc:
        raise ValueError("holder_email is invalid") from exc


def _safe_zip_member_name(name: str) -> str | None:
    """Return basename for a ZIP member, or None if the path is unsafe / not a PDF.

    Guards against:
    - Directory traversal via ``..`` components
    - Unix/Windows absolute paths (``/etc/passwd``, ``C:\\secret.pdf``)
    - Null-byte injection (``evil\x00.pdf``)
    """
    # Reject null bytes early — they can confuse path parsers
    if "\x00" in name:
        return None
    # Normalise all backslashes to forward slashes first
    normalized = name.replace("\\", "/")
    # Reject any absolute path (starts with one or more '/')
    if normalized.startswith("/"):
        return None
    # Reject Windows drive-letter paths: C:/, D:/, etc.
    if len(normalized) >= 2 and normalized[1] == ":" and normalized[0].isalpha():
        return None
    if not normalized or normalized.endswith("/"):
        return None
    parts = Path(normalized).parts
    if any(part == ".." for part in parts):
        return None
    basename = Path(normalized).name
    if basename.startswith("."):  # ._name.pdf: a hidden note a Mac adds next to every file it zips
        return None
    ext = Path(basename).suffix.lower()
    if ext not in {".pdf", ".jpg", ".jpeg", ".png", ".webp"}:
        return None
    return basename


def load_pdfs_from_zip(zip_bytes: bytes, *, lenient: bool = False) -> dict[str, bytes]:
    """Map lowercase basename -> PDF bytes. Rejects zip-slip and non-PDF entries quietly.

    The spreadsheet import may call a photo by its own name or by ``name.pdf``, so there a photo is listed under
    both. ``lenient`` is for matching: each file is listed once, and a damaged one is kept as it is, so that it is
    reported by name instead of stopping the whole ZIP."""
    if len(zip_bytes) > MAX_ZIP_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"ZIP file exceeds the maximum size of {MAX_ZIP_BYTES // (1024 * 1024)} MB.",
        )
    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="Invalid ZIP file.") from exc

    pdfs: dict[str, bytes] = {}
    expanded_bytes = 0
    with zf:
        if len(zf.infolist()) > MAX_BULK_ROWS * 2:
            raise HTTPException(status_code=413, detail="ZIP contains too many entries")
        for info in zf.infolist():
            basename = _safe_zip_member_name(info.filename)
            if not basename:
                continue
            expanded_bytes += info.file_size
            if expanded_bytes > MAX_ZIP_BYTES or len(pdfs) >= MAX_BULK_ROWS:
                raise HTTPException(status_code=413, detail="Expanded ZIP exceeds the bulk upload limit")
            if info.file_size > upload_validation.MAX_PDF_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"PDF '{basename}' exceeds the maximum size of {upload_validation.MAX_PDF_BYTES // (1024 * 1024)} MB.",
                )
            key = basename.casefold()
            if key in pdfs:
                raise HTTPException(
                    status_code=400,
                    detail=f"Duplicate document filename in ZIP: {basename}",
                )
            try:
                data = zf.read(info)
            except (RuntimeError, NotImplementedError) as exc:  # a ZIP with a password
                raise HTTPException(status_code=400, detail="This ZIP is locked with a password. Make one without a password and upload it again.") from exc
            except (zipfile.BadZipFile, zlib.error, EOFError) as exc:
                if not lenient:
                    raise HTTPException(status_code=400, detail=f"'{basename}' is damaged inside the ZIP.") from exc
                data = f"damaged {basename}".encode()
            ext = Path(basename).suffix.lower()
            if ext in {".jpg", ".jpeg", ".png", ".webp"}:
                try:
                    # Only the formats the file name promises: a renamed TIFF or GIF never reaches its decoder.
                    data = image_to_pdf(data, ("JPEG", "PNG", "WEBP"))
                except ValueError as exc:
                    if not lenient:
                        raise HTTPException(
                            status_code=400,
                            detail=f"Image '{basename}' could not be processed into PDF: {exc}",
                        ) from exc
            if lenient:  # each file is checked, and named if it is damaged, by the caller
                pdfs[key] = data
                continue
            try:
                upload_validation.validate_pdf_content(data)
            except HTTPException as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"ZIP entry '{basename}' is not a valid document: {exc.detail}",
                ) from exc
            pdfs[key] = data
            stem_pdf_key = f"{Path(basename).stem.casefold()}.pdf"
            if stem_pdf_key not in pdfs:
                pdfs[stem_pdf_key] = data

    if not pdfs:
        raise HTTPException(
            status_code=400,
            detail="ZIP contains no PDF files. Add one PDF per CSV row and name them to match pdf_filename.",
        )
    return pdfs


def upload_from_bytes(filename: str, content: bytes) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": "application/pdf"}),
    )


def parse_bulk_csv(csv_text: str, terms_agreed: bool) -> tuple[list[dict], list[dict]]:
    reader = csv.DictReader(io.StringIO(csv_text))
    if not reader.fieldnames:
        return [], [{"row": 0, "error": "CSV file is empty or has no headers"}]

    normalized_headers = [f.strip().lower() if f else "" for f in reader.fieldnames]
    if len(normalized_headers) != len(set(normalized_headers)):
        return [], [{"row": 0, "error": "CSV file contains duplicate column headers"}]
    headers = set(normalized_headers)
    missing = REQUIRED_COLUMNS - headers
    if missing:
        return [], [{
            "row": 0,
            "error": f"Missing required columns: {', '.join(sorted(missing))}",
        }]

    failed: list[dict] = []
    parsed_rows: list[dict] = []
    seen_in_file: set[tuple] = set()
    seen_pdfs: set[str] = set()
    seen_custom_ids: set[str] = set()
    current_year = local_today().year
    data_row_count = 0

    for row_number, raw_row in enumerate(reader, start=1):
        data_row_count = row_number
        if None in raw_row:
            failed.append({"row": row_number, "error": "Row contains more values than the CSV headers"})
            continue
        row = {
            (key.strip().lower() if key else ""): (value or "").strip()
            for key, value in raw_row.items()
            if key is not None
        }
        holder_name = row.get("holder_name", "")
        raw_doc_type = row.get("document_type", "").strip().upper()
        document_type = DOCUMENT_TYPE_ALIASES.get(raw_doc_type, raw_doc_type)
        department = (row.get("department") or "").strip() or "General"
        issue_year_text = (row.get("issue_year") or "").strip()
        grade_class = row.get("grade_class") or None
        custom_id = row.get("custom_id") or None
        evidence_type_csv = row.get("evidence_type", "").strip() or None
        holder_email_csv = row.get("holder_email", "").strip() or None
        pdf_filename = row.get("pdf_filename", "").strip()
        student_number = row.get("student_number", "").strip() or None
        qr_position = (row.get("qr_position") or "").strip().lower().replace(" ", "_")

        if not holder_name:
            failed.append({"row": row_number, "error": "holder_name is required"})
            continue
        if not document_type:
            failed.append({"row": row_number, "error": "document_type is required"})
            continue
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            allowed = ", ".join(sorted(ALLOWED_DOCUMENT_TYPES))
            failed.append({"row": row_number, "error": f"document_type must be one of: {allowed} (e.g. Degree, Certificate, Transcript)"})
            continue

        if not issue_year_text:
            issue_year = current_year
        elif not issue_year_text.isdigit():
            failed.append({"row": row_number, "error": f"issue_year must be a number, got '{issue_year_text}'"})
            continue
        else:
            issue_year = int(issue_year_text)
            if issue_year < 1900:
                failed.append({"row": row_number, "error": "issue_year cannot be before 1900"})
                continue
            if issue_year > current_year:
                failed.append({
                    "row": row_number,
                    "error": f"Issue year cannot be in the future. Current year is {current_year}",
                })
                continue

        if not qr_position:
            failed.append({
                "row": row_number,
                "error": "qr_position is required (bottom_right, bottom_left, top_left, top_right)",
            })
            continue
        if qr_position not in ALLOWED_QR_POSITIONS:
            allowed_qr = ", ".join(sorted(ALLOWED_QR_POSITIONS))
            failed.append({"row": row_number, "error": f"qr_position must be one of: {allowed_qr}"})
            continue

        if grade_class and len(grade_class) > 80:
            failed.append({"row": row_number, "error": "grade_class cannot be longer than 80 characters"})
            continue
        if not pdf_filename:
            failed.append({"row": row_number, "error": "pdf_filename is required"})
            continue
        valid_exts = (".pdf", ".jpg", ".jpeg", ".png", ".webp")
        if not pdf_filename.lower().endswith(valid_exts):
            failed.append({"row": row_number, "error": "pdf_filename must end with .pdf, .jpg, or .png"})
            continue
        pdf_key = Path(pdf_filename.replace("\\", "/")).name.casefold()
        if pdf_key in seen_pdfs:
            failed.append({"row": row_number, "error": f"Duplicate pdf_filename in this CSV: {pdf_filename}"})
            continue

        if not holder_email_csv:
            failed.append({"row": row_number, "error": "holder_email is required"})
            continue
        try:
            holder_email_csv = _normalize_optional_email(holder_email_csv)
            if not holder_email_csv:
                failed.append({"row": row_number, "error": "holder_email is required"})
                continue
        except ValueError:
            failed.append({"row": row_number, "error": "holder_email is invalid"})
            continue

        if custom_id and not terms_agreed:
            failed.append({
                "row": row_number,
                "error": "You must agree to the custom ID terms before using custom IDs in bulk registration.",
            })
            continue

        duplicate_key = (
            holder_name.casefold(),
            document_type,
            department.casefold(),
            issue_year,
        )
        if duplicate_key in seen_in_file:
            failed.append({"row": row_number, "error": "Duplicate document in this CSV batch"})
            continue
        if custom_id and custom_id in seen_custom_ids:
            failed.append({"row": row_number, "error": "Duplicate custom Document ID in this CSV batch"})
            continue

        seen_in_file.add(duplicate_key)
        seen_pdfs.add(pdf_key)
        if custom_id:
            seen_custom_ids.add(custom_id)

        parsed_rows.append(
            {
                "row": row_number,
                "holder_name": holder_name,
                "document_type": document_type,
                "department": department,
                "issue_year": issue_year,
                "grade_class": grade_class,
                "custom_document_id": custom_id,
                "evidence_type": evidence_type_csv,
                "holder_email": holder_email_csv,
                "student_number": student_number,
                "qr_position": qr_position,
                "pdf_filename": Path(pdf_filename.replace("\\", "/")).name,
                "pdf_key": pdf_key,
            }
        )

    if data_row_count == 0:
        failed.append({"row": 0, "error": "CSV file must contain at least one document row"})

    if len(parsed_rows) > MAX_BULK_ROWS:
        raise HTTPException(
            status_code=413,
            detail=f"Bulk import exceeds the maximum of {MAX_BULK_ROWS} rows per file.",
        )

    return parsed_rows, failed


def register_bulk_documents(
    db: Session,
    actor: User,
    parsed_rows: list[dict],
    failed: list[dict],
    pdfs: dict[str, bytes],
    *,
    dry_run: bool,
    create_missing_students: bool = True,
    notify_holders: bool = True,
) -> dict:
    registered: list[dict] = []
    matched_students = 0
    new_students = 0
    staged_storage_artifacts: list[str] = []
    pending_approval_count = 0
    shared_ids: dict[str, set[str]] = {}

    for parsed in parsed_rows:
        pdf_bytes = pdfs.get(parsed["pdf_key"])
        if pdf_bytes is None:
            failed.append({
                "row": parsed["row"], "filename": parsed.get("pdf_filename"), "holder_name": parsed.get("holder_name"), "student_number": parsed.get("student_number"),
                "error": (
                    f"PDF not found in ZIP for pdf_filename '{parsed['pdf_filename']}'. "
                    "Filenames must match exactly (case-insensitive)."
                ),
            })
            continue

        registered_item: dict | None = None
        notification: dict | None = None
        matched_student = False
        created_student = False
        row_storage_artifacts: list[str] = []
        # A PIN is only for somebody without an email. It is shown once, in the answer to this request.
        pin = new_pin() if parsed.get("create_pin") and not parsed.get("holder_email") else None
        try:
            with db.begin_nested():
                student_id = None
                if parsed.get("student_number"):
                    student = db.query(Student).filter(
                        Student.student_number == parsed["student_number"],
                        Student.institution_id == actor.institution_id,
                    ).first()
                    if student:
                        matched_student = True
                    elif not create_missing_students:
                        raise HTTPException(
                            status_code=400,
                            detail="Student profile missing and create_missing_students is false",
                        )
                    else:
                        student = Student(
                            institution_id=actor.institution_id,
                            student_number=parsed["student_number"],
                            full_name=parsed["holder_name"],
                            email=parsed.get("holder_email"),
                            program=parsed["department"],
                            department=parsed["department"],
                            created_by=actor.id,
                        )
                        db.add(student)
                        db.flush()
                        created_student = True
                    student_id = student.id

                source = upload_from_bytes(parsed["pdf_filename"], pdf_bytes)
                doc_meta = {}
                if parsed.get("qr_position"):
                    doc_meta["qr_position"] = parsed["qr_position"]
                doc = create_document_record(
                    db=db,
                    actor=actor,
                    holder_name=parsed["holder_name"],
                    document_type=parsed["document_type"],
                    department=parsed["department"],
                    issue_year=parsed["issue_year"],
                    grade_class=parsed["grade_class"],
                    source_file=source,
                    commit=False,
                    custom_document_id=parsed["custom_document_id"],
                    custom_id_agreed_at=(
                        datetime.now(timezone.utc).replace(tzinfo=None)
                        if parsed["custom_document_id"]
                        else None
                    ),
                    evidence_type=(
                        parsed.get("evidence_type")
                        or getattr(actor.institution, "default_evidence_type", "full_transcript")
                        or "full_transcript"
                    ),
                    document_metadata=doc_meta or None,
                    holder_email=parsed.get("holder_email"),
                    student_id=student_id,
                    verification_pin_hash=hash_pin(pin) if pin else None,
                    expires_at=parsed.get("expires_at"),
                    storage_artifacts=row_storage_artifacts,
                    shared_source_of=(
                        frozenset(shared_ids.get(parsed["pdf_key"], ()))
                        if parsed.get("shared_source")
                        else None
                    ),
                )
                if parsed.get("shared_source"):
                    shared_ids.setdefault(parsed["pdf_key"], set()).add(doc.public_document_id)
                registered_item = {
                    "id": str(getattr(doc, "id", None) or uuid.uuid4()),
                    "row": parsed["row"],
                    "holder_name": doc.holder_name,
                    "document_type": doc.document_type,
                    "department": doc.department,
                    "issue_year": doc.issue_year,
                    "grade_class": doc.grade_class,
                    "public_document_id": doc.public_document_id,
                    "pdf_filename": parsed["pdf_filename"],
                    "qr_public_url": (
                        f"/api/v1/verification/{quote(doc.public_document_id, safe='')}"
                        "/qr" if doc.status.value == "active" else None
                    ),
                    "status": doc.status.value,
                    "verification_pin": pin,
                }
                if doc.status.value == "active":
                    doc_student = getattr(doc, "student", None)
                    doc_holder_email = getattr(doc, "holder_email", None)
                    student_email = getattr(doc_student, "email", None) if doc_student else None
                    target_email = doc_holder_email or student_email
                    if target_email and notify_holders:
                        notification = {
                            "holder_name": doc.holder_name,
                            "to_email": target_email,
                            "public_document_id": doc.public_document_id,
                            "institution_name": actor.institution.name,
                            "document_type": doc.document_type,
                        }
            registered.append(registered_item)
            if notification:
                # Queued in this same transaction: the email exists exactly when the document does, and the
                # outbox worker retries it until it is delivered. (A dry run rolls it back with everything else.)
                from app.services.outbox_service import queue_document_issued_notice

                queue_document_issued_notice(db, **notification)
            staged_storage_artifacts.extend(row_storage_artifacts)
            pending_approval_count += int(registered_item["status"] == "pending_approval")
            matched_students += int(matched_student)
            new_students += int(created_student)
        except HTTPException as exc:
            _cleanup_storage_artifacts(row_storage_artifacts)
            failed.append({"row": parsed["row"], "filename": parsed.get("pdf_filename"), "holder_name": parsed.get("holder_name"), "student_number": parsed.get("student_number"), "error": friendly_bulk_error(exc.detail)})
        except Exception as exc:
            _cleanup_storage_artifacts(row_storage_artifacts)
            logger.error(
                "Bulk document registration failed on row %s (%s)",
                parsed["row"],
                type(exc).__name__,
            )
            failed.append({"row": parsed["row"], "filename": parsed.get("pdf_filename"), "holder_name": parsed.get("holder_name"), "student_number": parsed.get("student_number"), "error": "Document could not be registered due to an internal error."})

    total_rows = len(registered) + len(failed)

    if dry_run:
        try:
            db.rollback()
        finally:
            _cleanup_storage_artifacts(staged_storage_artifacts)
    elif registered:
        try:
            db.commit()
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            try:
                db.rollback()
            except Exception as rollback_error:
                logger.error(
                    "Bulk document transaction rollback failed (%s)",
                    type(rollback_error).__name__,
                )
            finally:
                _cleanup_storage_artifacts(staged_storage_artifacts)
            raise
        if (
            pending_approval_count
            and actor.role == UserRole.registrar
            and getattr(actor.institution, "official_email", None)
        ):
            base_url = settings.VERIFY_BASE_URL.removesuffix("/verify").rstrip("/")
            queue_email_after_commit(db, actor.institution.official_email, *build_bulk_pending_approval_admin_notice(
                institution_name=actor.institution.name,
                pending_count=pending_approval_count,
                submitted_by_email=getattr(actor, "email", "Unknown User"),
                dashboard_url=f"{base_url}/dashboard/documents/pending",
            ), kind="bulk_pending_approval")

    return bulk_result(total_rows, registered, sorted(failed, key=lambda x: x["row"]), matched_students, new_students)
