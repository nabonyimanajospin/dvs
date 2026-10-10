from uuid import UUID

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.deps import require_compliant_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.document import Document
from app.models.enums import UserRole
from app.models.student import Student
from app.models.user import User
from app.services.search_text import LIKE_ESCAPE, like_contains

router = APIRouter()

class SearchResultStudent(BaseModel):
    id: UUID
    student_number: str
    full_name: str
    program: str | None

class SearchResultDocument(BaseModel):
    id: UUID
    public_document_id: str
    document_type: str
    holder_name: str | None

class SearchResponse(BaseModel):
    students: list[SearchResultStudent]
    documents: list[SearchResultDocument]

@router.get("", response_model=dict)
def global_search(
    request: Request,
    q: str = "",
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    query = q.strip()
    if not query:
        return success_response(
            data={"students": [], "documents": []},
            request_id=getattr(request.state, "request_id", None),
        )

    term = like_contains(query)

    students = (
        db.query(Student)
        .filter(
            Student.institution_id == actor.institution_id,
            or_(
                Student.full_name.ilike(term, escape=LIKE_ESCAPE),
                Student.student_number.ilike(term, escape=LIKE_ESCAPE),
                Student.email.ilike(term, escape=LIKE_ESCAPE),
            )
        )
        .limit(5)
        .all()
    )

    documents = (
        db.query(Document)
        .filter(
            Document.institution_id == actor.institution_id,
            Document.deleted_at.is_(None),
            or_(
                Document.public_document_id.ilike(term, escape=LIKE_ESCAPE),
                Document.holder_name.ilike(term, escape=LIKE_ESCAPE),
            )
        )
        .limit(5)
        .all()
    )

    data = {
        "students": [
            {
                "id": s.id,
                "student_number": s.student_number,
                "full_name": s.full_name,
                "program": s.program,
            }
            for s in students
        ],
        "documents": [
            {
                "id": d.id,
                "public_document_id": d.public_document_id,
                "document_type": d.document_type,
                "holder_name": d.holder_name,
            }
            for d in documents
        ],
    }

    return success_response(
        data=data,
        request_id=getattr(request.state, "request_id", None),
    )
