from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models.institution import Institution
from app.models.user import User
from app.models.enums import InstitutionStatus, UserRole
from app.schemas.institution import InstitutionCreate


def validate_institution_request(db: Session, payload: InstitutionCreate) -> None:
    existing_name = db.query(Institution).filter(
        Institution.name.ilike(payload.name.strip())
    ).first()
    if existing_name:
        if existing_name.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="An institution with this name already exists")

    existing_code = db.query(Institution).filter(
        Institution.code == payload.code.upper()
    ).first()
    if existing_code:
        if existing_code.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This institution code is already taken")

    existing_email = db.query(Institution).filter(
        Institution.official_email == payload.official_email.lower()
    ).first()
    if existing_email:
        if existing_email.status == InstitutionStatus.suspended:
            raise HTTPException(status_code=409, detail="This institution has been suspended. Please contact DVS support to reactivate your account.")
        raise HTTPException(status_code=409, detail="This email address is already registered")

    if db.query(User).filter(
        User.email == payload.official_email.lower()
    ).first():
        raise HTTPException(status_code=409, detail="This email address is already in use")


def create_institution_request(db: Session, payload: InstitutionCreate) -> Institution:
    validate_institution_request(db, payload)
    row = Institution(
        name=payload.name.strip(),
        code=payload.code.strip().upper(),
        official_email=payload.official_email.lower(),
        pending_password_hash=hash_password(payload.password),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row
