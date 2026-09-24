import uuid
from sqlalchemy.orm import Session
from fastapi import HTTPException, UploadFile
from pathlib import Path

from app.models.document_template import DocumentTemplate
from app.schemas.template import TemplateUpdate, TemplateResponse
from app.services.storage import storage


def create_template(db: Session, institution_id: uuid.UUID, name: str, source_file: UploadFile) -> DocumentTemplate:
    # Validate and save file
    ext = Path(source_file.filename).suffix.lower()
    if ext not in [".png", ".jpg", ".jpeg", ".pdf"]:
        raise HTTPException(status_code=400, detail="Only PNG, JPG, or PDF files are allowed for templates.")

    content = source_file.file.read()
    storage_backend = storage()
    object_key = f"templates/{institution_id}/{uuid.uuid4()}{ext}"
    storage_backend.save(object_key, content)

    template = DocumentTemplate(
        institution_id=institution_id,
        name=name,
        template_file_url=object_key,
        fields=[],
    )
    db.add(template)
    db.commit()
    db.refresh(template)
    return template


def get_templates(db: Session, institution_id: uuid.UUID) -> list[DocumentTemplate]:
    return db.query(DocumentTemplate).filter(DocumentTemplate.institution_id == institution_id).all()


def get_template(db: Session, institution_id: uuid.UUID, template_id: uuid.UUID) -> DocumentTemplate:
    template = db.query(DocumentTemplate).filter(
        DocumentTemplate.institution_id == institution_id,
        DocumentTemplate.id == template_id
    ).first()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    return template


def update_template_fields(db: Session, institution_id: uuid.UUID, template_id: uuid.UUID, data: TemplateUpdate) -> DocumentTemplate:
    template = get_template(db, institution_id, template_id)
    # Convert pydantic models to dicts for JSONB
    template.fields = [field.model_dump() for field in data.fields]
    db.commit()
    db.refresh(template)
    return template
