import uuid

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.models.document_template import DocumentTemplate
from app.schemas.template import TemplateUpdate
from app.services.storage import storage
from app.services.upload_validation import validate_pdf_content

MAX_TEMPLATE_BYTES = 20 * 1024 * 1024


def template_extension_from_content(content: bytes) -> str:
    """Accept a template only when the bytes are a PNG, JPEG, or PDF."""
    if content.startswith(b"%PDF"):
        validate_pdf_content(content)
        return ".pdf"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    raise HTTPException(status_code=400, detail="Template file must be a PNG, JPEG, or PDF.")


def create_template(db: Session, institution_id: uuid.UUID, name: str, source_file: UploadFile) -> DocumentTemplate:
    content = source_file.file.read(MAX_TEMPLATE_BYTES + 1)
    if len(content) > MAX_TEMPLATE_BYTES:
        raise HTTPException(status_code=413, detail="Template file is too large. Maximum allowed size is 20 MB.")
    ext = template_extension_from_content(content)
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
