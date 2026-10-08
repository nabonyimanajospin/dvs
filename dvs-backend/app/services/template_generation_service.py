import csv
import io
import logging
from uuid import UUID
from datetime import datetime, timezone
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
import pypdf
from typing import Dict

from sqlalchemy.orm import Session, joinedload

from app.core.database import SessionLocal
from app.models.document_template import DocumentTemplate
from app.models.user import User
from app.services.bulk_document_service import ALLOWED_DOCUMENT_TYPES
from app.services.template_service import get_template
from app.services.document_service import create_document_record
from app.services.storage import storage

logger = logging.getLogger(__name__)


def calculate_font_size(c: canvas.Canvas, text: str, font_name: str, max_width: int, starting_size: int, min_size: int = 6) -> int:
    size = starting_size
    while size >= min_size:
        width = c.stringWidth(text, font_name, size)
        if width <= max_width:
            return size
        size -= 1
    return min_size


def generate_single_document(db: Session, actor: User, template: DocumentTemplate, row_data: Dict[str, str], pdf_content: bytes) -> tuple[str, bool, str]:
    try:
        pdf_reader = pypdf.PdfReader(io.BytesIO(pdf_content))
        page = pdf_reader.pages[0]
        page_width = float(page.mediabox.width)
        page_height = float(page.mediabox.height)

        packet = io.BytesIO()
        c = canvas.Canvas(packet, pagesize=(page_width, page_height))
        
        for field in template.fields:
            name = field["name"]
            if name not in row_data:
                raise ValueError(f"Missing required field in CSV: {name}")
                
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
            c.setFont(font_name, final_size)
            
            color = field.get("color", "#000000")
            c.setFillColor(color)
            
            x = field["x"]
            y = field["y"]
            y_inverted = page_height - y
            
            align = field.get("align", "left")
            text_width = c.stringWidth(text, font_name, final_size)
            
            if align == "center":
                x -= (text_width / 2.0)
            elif align == "right":
                x -= text_width
                
            c.drawString(x, y_inverted, text)
            
        c.save()
        packet.seek(0)
        
        overlay_pdf = pypdf.PdfReader(packet)
        output_pdf = pypdf.PdfWriter()
        
        page.merge_page(overlay_pdf.pages[0])
        output_pdf.add_page(page)
        
        final_pdf_bytes = io.BytesIO()
        output_pdf.write(final_pdf_bytes)
        final_pdf_content = final_pdf_bytes.getvalue()
        
        class MockUploadFile:
            def __init__(self, content):
                self.file = io.BytesIO(content)
                self.filename = "bulk_generated.pdf"
            def read(self):
                self.file.seek(0)
                return self.file.read()
            def seek(self, pos):
                self.file.seek(pos)

        mock_file = MockUploadFile(final_pdf_content)

        holder_name = row_data.get("holder_name") or row_data.get("student_name", "Unknown")
        raw_type = row_data.get("document_type")
        if raw_type is None or not str(raw_type).strip():
            raise ValueError("document_type is required")
        document_type = str(raw_type).strip().upper()
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            allowed = ", ".join(sorted(ALLOWED_DOCUMENT_TYPES))
            raise ValueError(f"document_type must be one of: {allowed}")
        department = row_data.get("department", "General")
        
        try:
            issue_year = int(row_data.get("issue_year", datetime.now(timezone.utc).year))
        except ValueError:
            issue_year = datetime.now(timezone.utc).year

        doc = create_document_record(
            db=db,
            actor=actor,
            holder_name=holder_name,
            document_type=document_type,
            department=department,
            issue_year=issue_year,
            grade_class=row_data.get("grade_class"),
            source_file=mock_file,
            commit=False,
            document_metadata={"created_via": "bulk_template", "qr_position": row_data.get("qr_position", "bottom_right")}
        )
        db.flush()
        db.commit()
        return doc.public_document_id, True, ""

    except Exception as e:
        db.rollback()
        logger.error("Failed to generate row (%s)", type(e).__name__)
        return "", False, "Document could not be generated."


def process_template_bulk_job(actor_id: UUID, template_id: UUID, csv_content: str, result_tracker: dict, qr_position: str = "bottom_right"):
    """Run generation on a fresh session. Do not reuse the request-scoped Session."""
    db = SessionLocal()
    try:
        actor = (
            db.query(User)
            .options(joinedload(User.institution))
            .filter(User.id == actor_id)
            .first()
        )
        if not actor or not actor.institution_id:
            result_tracker["status"] = "failed"
            result_tracker["error"] = "Bulk generation failed. Check the CSV and template, then try again."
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
                result_tracker["status"] = "failed"
                result_tracker["error"] = f"Missing CSV column '{req}'"
                return

        success_count = 0
        failure_count = 0
        
        for row in reader:
            if "qr_position" not in row:
                row["qr_position"] = qr_position
            _public_document_id, success, _error = generate_single_document(db, actor, template, row, pdf_content)
            if success:
                success_count += 1
            else:
                failure_count += 1
                
        result_tracker["status"] = "completed"
        result_tracker["success"] = success_count
        result_tracker["failed"] = failure_count

    except Exception as e:
        logger.error("Bulk generation job failed (%s)", type(e).__name__)
        result_tracker["status"] = "failed"
        result_tracker["error"] = "Bulk generation failed. Check the CSV and template, then try again."
    finally:
        db.close()
