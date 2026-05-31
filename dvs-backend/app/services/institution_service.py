from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.institution import Institution
from app.models.user import User
from app.models.enums import InstitutionStatus, UserRole
from app.schemas.institution import InstitutionCreate
from app.services.text_sanitizer import sanitize_text


def validate_institution_request(db: Session, payload: InstitutionCreate) -> None:
    name = sanitize_text(payload.name)
    code = sanitize_text(payload.code).upper()
    official_email = payload.official_email.lower()

    existing_name = db.query(Institution).filter(
        Institution.name.ilike(name)
    ).first()
    if existing_name:
        if existing_name.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="An institution with this name already exists")

    existing_code = db.query(Institution).filter(
        Institution.code == code
    ).first()
    if existing_code:
        if existing_code.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This institution code is already taken")

    existing_email = db.query(Institution).filter(
        Institution.official_email == official_email
    ).first()
    if existing_email:
        if existing_email.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This email address is already registered")

    if db.query(User).filter(
        User.email == official_email
    ).first():
        raise HTTPException(status_code=409, detail="This email address is already in use")


def create_institution_request(db: Session, payload: InstitutionCreate) -> Institution:
    validate_institution_request(db, payload)
    row = Institution(
        name=sanitize_text(payload.name),
        code=sanitize_text(payload.code).upper(),
        official_email=payload.official_email.lower(),
        pending_password_hash=hash_password(payload.password),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row
