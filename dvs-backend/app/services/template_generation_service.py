import csv
import io
import logging
from uuid import UUID
from datetime import datetime, timezone
import traceback
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import pypdf
from typing import Dict, Any

from sqlalchemy.orm import Session
from fastapi import BackgroundTasks

from app.models.document_template import DocumentTemplate
from app.models.user import User
from app.services.template_service import get_template
from app.services.document_service import create_document_record
from app.services.storage import storage
from app.models.enums import DocumentStatus
from fastapi import UploadFile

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
        document_type = row_data.get("document_type", template.name)
        department = row_data.get("department", "General")
        
        try:
            issue_year = int(row_data.get("issue_year", datetime.now(timezone.utc).year))
        except ValueError:
            issue_year = datetime.now(timezone.utc).year

        doc = create_document_record(
            db=db,
            actor=actor,
            holder_name=holder_name,
            document_type=document_type[:10], # Truncate to ensure it fits or assume mapped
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
        logger.error(f"Failed to generate row: {e}")
        return "", False, str(e)


def process_template_bulk_job(db: Session, actor: User, template_id: UUID, csv_content: str, result_tracker: dict, qr_position: str = "bottom_right"):
    try:
        template = get_template(db, actor.institution_id, template_id)
        storage_backend = storage()
        pdf_content = storage_backend.read(template.template_file_url)
        
        reader = csv.DictReader(io.StringIO(csv_content))
        headers = reader.fieldnames or []
        
        required_fields = [f["name"] for f in template.fields]
        for req in required_fields:
            if req not in headers:
                result_tracker["status"] = "failed"
                result_tracker["error"] = f"Missing CSV column '{req}'"
                return

        success_count = 0
        failure_count = 0
        details = []
        
        for row in reader:
            if "qr_position" not in row:
                row["qr_position"] = qr_position
            pub_id, success, err = generate_single_document(db, actor, template, row, pdf_content)
            if success:
                success_count += 1
                details.append({"row": row, "status": "success", "id": pub_id})
            else:
                failure_count += 1
                details.append({"row": row, "status": "failed", "error": err})
                
        result_tracker["status"] = "completed"
        result_tracker["success"] = success_count
        result_tracker["failed"] = failure_count
        result_tracker["details"] = details

    except Exception as e:
        logger.error(f"Bulk Generation Job Error: {e}")
        result_tracker["status"] = "failed"
        result_tracker["error"] = str(e)
