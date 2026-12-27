import csv
import io
import logging
import re
from datetime import datetime, timezone
from uuid import UUID

import pypdf
from email_validator import EmailNotValidError, validate_email
from fastapi import HTTPException
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfgen import canvas
from sqlalchemy.orm import Session, joinedload

from app.core.database import SessionLocal
from app.models.document_template import DocumentTemplate
from app.models.student import Student
from app.models.template_generation_job import TemplateGenerationJob
from app.models.user import User
from app.services.bulk_document_service import ALLOWED_DOCUMENT_TYPES
from app.services.document_service import create_document_record
from app.services.storage import storage
from app.services.template_service import get_template

logger = logging.getLogger(__name__)


def calculate_font_size(c: canvas.Canvas, text: str, font_name: str, max_width: int, starting_size: int, min_size: int = 6) -> int:
    size = starting_size
    while size >= min_size:
        width = c.stringWidth(text, font_name, size)
        if width <= max_width:
            return size
        size -= 1
    return min_size


class RowError(ValueError):
    """A problem with one CSV row, worded for the person who has to fix the file."""


MAX_RECORDED_ROW_ERRORS = 200


def _plain_reason(detail) -> str:
    """The words of a refusal from the issuing code, whether it sent text or a structured message."""
    if isinstance(detail, dict):
        detail = detail.get("message") or detail.get("detail") or ""
    text = str(detail or "").strip()
    return text or "Document could not be generated."


def _issue_year(value) -> int:
    this_year = datetime.now(timezone.utc).year
    text = str(value).strip() if value is not None else ""
    if not text:
        return this_year  # no year given: this year, as before
    if not re.fullmatch(r"\d{4}", text):
        raise RowError(f"issue_year must be a four-digit year like {this_year}, not '{text}'")
    year = int(text)
    if year < 1900 or year > this_year:
        raise RowError(f"issue_year must be between 1900 and {this_year}, not {year}")
    return year


def _holder_email(value) -> str | None:
    text = str(value).strip() if value is not None else ""
    if not text:
        return None
    try:
        return validate_email(text, check_deliverability=False).normalized.lower()
    except EmailNotValidError:
        raise RowError(f"holder_email '{text}' is not a valid email address") from None


def _student_id(db: Session, actor: User, value):
    number = str(value).strip() if value is not None else ""
    if not number:
        return None
    student = (
        db.query(Student)
        .filter(Student.institution_id == actor.institution_id, Student.student_number == number)
        .first()
    )
    if student is None:
        raise RowError(f"student_number {number} is not registered. Add the student first, or leave the column empty.")
    return student.id


def _render_certificate(template: DocumentTemplate, row_data: dict[str, str], pdf_content: bytes) -> bytes:
    """Write the row's values onto the first page of the template. Every other page of the template is kept."""
    pdf_reader = pypdf.PdfReader(io.BytesIO(pdf_content))
    page = pdf_reader.pages[0]
    page_width = float(page.mediabox.width)
    page_height = float(page.mediabox.height)

    packet = io.BytesIO()
    c = canvas.Canvas(packet, pagesize=(page_width, page_height))

    for field in template.fields:
        name = field["name"]
        if name not in row_data:
            raise RowError(f"The CSV has no column '{name}', which the template needs")

        text = str(row_data[name]).strip()
        if not text:
            continue

        font_name = field.get("font", "Helvetica")
        try:
            pdfmetrics.getFont(font_name)
        except KeyError:
            font_name = "Helvetica"

        starting_size = field.get("size", 12)
        max_width = field.get("max_width", int(page_width))

        final_size = calculate_font_size(c, text, font_name, max_width, starting_size)
        if c.stringWidth(text, font_name, final_size) > max_width + 0.5:
            raise RowError(f"The value for '{name}' is too long to fit its box on the template, even at the smallest size")
        c.setFont(font_name, final_size)

        try:
            c.setFillColor(field.get("color", "#000000"))
        except Exception:
            raise RowError(f"The colour set for '{name}' on the template is not a valid colour") from None

        x = field["x"]
        y_inverted = page_height - field["y"]
        align = field.get("align", "left")
        text_width = c.stringWidth(text, font_name, final_size)
        if align == "center":
            x -= text_width / 2.0
        elif align == "right":
            x -= text_width
        c.drawString(x, y_inverted, text)

    c.showPage()  # a template with no fields still gets an (empty) overlay page to merge
    c.save()
    packet.seek(0)

    overlay_pdf = pypdf.PdfReader(packet)
    output_pdf = pypdf.PdfWriter()
    # Added first, then written on: pypdf 7 refuses to change a page that is still only being read.
    output_pdf.add_page(page).merge_page(overlay_pdf.pages[0])
    for extra_page in pdf_reader.pages[1:]:
        output_pdf.add_page(extra_page)

    final_pdf_bytes = io.BytesIO()
    output_pdf.write(final_pdf_bytes)
    return final_pdf_bytes.getvalue()


def generate_single_document(db: Session, actor: User, template: DocumentTemplate, row_data: dict[str, str], pdf_content: bytes) -> tuple[str, bool, str]:
    """Make one document from one CSV row. Returns (document id, succeeded, reason when it did not).

    Nothing is guessed: a missing holder name, an unreadable year, a value that does not fit its box or an
    unknown student is reported against the row instead of being replaced with something that looks plausible.
    """
    try:
        holder_name = (row_data.get("holder_name") or row_data.get("student_name") or "").strip()
        if not holder_name:
            raise RowError("holder_name is required (or a student_name column)")
        raw_type = row_data.get("document_type")
        if raw_type is None or not str(raw_type).strip():
            raise RowError("document_type is required")
        document_type = str(raw_type).strip().upper()
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            allowed = ", ".join(sorted(ALLOWED_DOCUMENT_TYPES))
            raise RowError(f"document_type must be one of: {allowed}")
        issue_year = _issue_year(row_data.get("issue_year"))
        holder_email = _holder_email(row_data.get("holder_email"))
        student_id = _student_id(db, actor, row_data.get("student_number"))
        department = (row_data.get("department") or "").strip() or "General"

        final_pdf_content = _render_certificate(template, row_data, pdf_content)

        class MockUploadFile:
            def __init__(self, content):
                self.file = io.BytesIO(content)
                self.filename = "bulk_generated.pdf"

            def read(self):
                self.file.seek(0)
                return self.file.read()

            def seek(self, pos):
                self.file.seek(pos)

        doc = create_document_record(
            db=db,
            actor=actor,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            grade_class=row_data.get("grade_class"),
            source_file=MockUploadFile(final_pdf_content),
            commit=False,
            holder_email=holder_email,
            student_id=student_id,
            document_metadata={"created_via": "bulk_template", "qr_position": row_data.get("qr_position", "bottom_right")},
        )
        db.flush()
        db.commit()
        return doc.public_document_id, True, ""

    except RowError as exc:
        db.rollback()
        return "", False, str(exc)
    except HTTPException as exc:
        db.rollback()
        return "", False, _plain_reason(exc.detail)
    except Exception as e:
        db.rollback()
        logger.error("Failed to generate row (%s)", type(e).__name__)
        return "", False, "Document could not be generated."


def generate_rows(db: Session, actor: User, template: DocumentTemplate, rows, pdf_content: bytes, job_id: UUID, qr_position: str) -> tuple[int, int]:
    """Generate every row, recording progress, and the reason for each failure, on the job row.

    Stops quietly if the job is cancelled or no longer processing. Returns (succeeded, failed).
    """
    success_count = 0
    failure_count = 0
    row_errors: list[dict] = []
    for row_number, row in enumerate(rows, start=1):
        job = db.query(TemplateGenerationJob).filter(TemplateGenerationJob.id == job_id).first()
        if not job or job.status != "processing":
            break
        if "qr_position" not in row:
            row["qr_position"] = qr_position
        _public_document_id, success, reason = generate_single_document(db, actor, template, row, pdf_content)
        job = db.query(TemplateGenerationJob).filter(TemplateGenerationJob.id == job_id).first()
        if not job or job.status != "processing":
            break
        if success:
            success_count += 1
        else:
            failure_count += 1
            if len(row_errors) < MAX_RECORDED_ROW_ERRORS:
                row_errors.append({"row": row_number, "error": reason})
        job.success_count = success_count
        job.failed_count = failure_count
        job.row_errors = list(row_errors)
        db.commit()
    return success_count, failure_count


def _finish_job(db: Session, job: TemplateGenerationJob, status: str, error: str | None = None) -> None:
    job.status = status
    job.error = error
    job.finished_at = datetime.now(timezone.utc)
    db.commit()


def mark_interrupted_template_jobs(db: Session) -> int:
    """A restart cannot finish a PDF that was mid-write. Record that the batch stopped."""
    now = datetime.now(timezone.utc)
    rows = (
        db.query(TemplateGenerationJob)
        .filter(TemplateGenerationJob.status == "processing")
        .all()
    )
    for job in rows:
        job.status = "interrupted"
        job.error = (
            "Generation stopped before the batch finished. "
            "Documents already created are saved. Run the remaining rows again."
        )
        job.finished_at = now
    if rows:
        db.commit()
    return len(rows)


def process_template_bulk_job(actor_id: UUID, template_id: UUID, csv_content: str, job_id: UUID, qr_position: str = "bottom_right"):
    """Run generation on a fresh session and record progress on the job row."""
    db = SessionLocal()
    try:
        job = db.query(TemplateGenerationJob).filter(TemplateGenerationJob.id == job_id).first()
        if not job or job.status != "processing":
            return

        actor = (
            db.query(User)
            .options(joinedload(User.institution))
            .filter(User.id == actor_id)
            .first()
        )
        if not actor or not actor.institution_id or actor.institution_id != job.institution_id:
            _finish_job(db, job, "failed", "Bulk generation failed. Check the CSV and template, then try again.")
            return

        template = get_template(db, actor.institution_id, template_id)
        storage_backend = storage()
        pdf_content = storage_backend.read(template.template_file_url)

        reader = csv.DictReader(io.StringIO(csv_content))
        headers = [header.strip() if header else "" for header in (reader.fieldnames or [])]
        reader.fieldnames = headers

        required_fields = [f["name"] for f in template.fields]
        for req in required_fields:
            if req not in headers:
                _finish_job(db, job, "failed", f"Missing CSV column '{req}'")
                return

        generate_rows(db, actor, template, reader, pdf_content, job_id, qr_position)

        job = db.query(TemplateGenerationJob).filter(TemplateGenerationJob.id == job_id).first()
        if job and job.status == "processing":
            _finish_job(db, job, "completed")

    except Exception as e:
        logger.error("Bulk generation job failed (%s)", type(e).__name__)
        db.rollback()
        job = db.query(TemplateGenerationJob).filter(TemplateGenerationJob.id == job_id).first()
        if job and job.status == "processing":
            _finish_job(db, job, "failed", "Bulk generation failed. Check the CSV and template, then try again.")
    finally:
        db.close()
