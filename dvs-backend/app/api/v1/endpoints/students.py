from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api.deps import require_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.academic_record import AcademicRecord
from app.models.enums import UserRole
from app.models.student import Student
from app.models.user import User
from app.schemas.common import ApiResponse
from app.schemas.student import (
    AcademicRecordCreate,
    AcademicRecordOut,
    StudentCreate,
    StudentListItem,
    StudentOut,
)
from app.services.audit import write_audit_log
from app.services.text_sanitizer import sanitize_text

router = APIRouter()


def _get_student_or_404(db: Session, student_id: UUID, institution_id: UUID) -> Student:
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.institution_id == institution_id,
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


@router.get("", response_model=ApiResponse[list[StudentListItem]])
def list_students(
    request: Request,
    search: str | None = None,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    query = db.query(Student).filter(Student.institution_id == actor.institution_id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter(
            Student.full_name.ilike(term) | Student.student_number.ilike(term)
        )
    students = query.order_by(Student.full_name).all()
    return success_response(
        data=[StudentListItem.model_validate(s) for s in students],
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("", response_model=ApiResponse[StudentOut])
def register_student(
    payload: StudentCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    # Check duplicate student number within institution
    existing = db.query(Student).filter(
        Student.institution_id == actor.institution_id,
        Student.student_number == payload.student_number.strip(),
    ).first()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Student number '{payload.student_number}' is already registered in your institution.",
        )

    student = Student(
        institution_id=actor.institution_id,
        student_number=payload.student_number.strip(),
        full_name=sanitize_text(payload.full_name),
        national_id=payload.national_id.strip() if payload.national_id else None,
        date_of_birth=payload.date_of_birth,
        email=payload.email.strip().lower() if payload.email else None,
        phone=payload.phone.strip() if payload.phone else None,
        program=sanitize_text(payload.program) if payload.program else None,
        department=sanitize_text(payload.department) if payload.department else None,
        level=sanitize_text(payload.level) if payload.level else None,
        enrollment_year=payload.enrollment_year,
        graduation_year=payload.graduation_year,
        created_by=actor.id,
    )
    db.add(student)
    write_audit_log(
        db,
        action="student.create",
        target_type="student",
        target_id=payload.student_number,
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"institution_id": str(actor.institution_id), "full_name": student.full_name},
    )
    db.commit()
    db.refresh(student)
    return success_response(
        data=StudentOut.model_validate(student),
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/{student_id}", response_model=ApiResponse[StudentOut])
def get_student(
    student_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    student = _get_student_or_404(db, student_id, actor.institution_id)
    return success_response(
        data=StudentOut.model_validate(student),
        request_id=getattr(request.state, "request_id", None),
    )


@router.put("/{student_id}", response_model=ApiResponse[StudentOut])
def update_student(
    student_id: UUID,
    payload: StudentCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    student = _get_student_or_404(db, student_id, actor.institution_id)

    # If student number changed, check it's not taken
    if student.student_number != payload.student_number.strip():
        conflict = db.query(Student).filter(
            Student.institution_id == actor.institution_id,
            Student.student_number == payload.student_number.strip(),
        ).first()
        if conflict:
            raise HTTPException(
                status_code=409,
                detail=f"Student number '{payload.student_number}' is already taken.",
            )

    student.student_number = payload.student_number.strip()
    student.full_name = sanitize_text(payload.full_name)
    student.national_id = payload.national_id.strip() if payload.national_id else None
    student.date_of_birth = payload.date_of_birth
    student.email = payload.email.strip().lower() if payload.email else None
    student.phone = payload.phone.strip() if payload.phone else None
    student.program = sanitize_text(payload.program) if payload.program else None
    student.department = sanitize_text(payload.department) if payload.department else None
    student.level = sanitize_text(payload.level) if payload.level else None
    student.enrollment_year = payload.enrollment_year
    student.graduation_year = payload.graduation_year

    write_audit_log(
        db,
        action="student.update",
        target_type="student",
        target_id=str(student_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"full_name": student.full_name},
    )
    db.commit()
    db.refresh(student)
    return success_response(
        data=StudentOut.model_validate(student),
        request_id=getattr(request.state, "request_id", None),
    )


# ── Academic Records ──────────────────────────────────────────────────────────

@router.get("/{student_id}/records", response_model=ApiResponse[list[AcademicRecordOut]])
def list_academic_records(
    student_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    _get_student_or_404(db, student_id, actor.institution_id)
    records = (
        db.query(AcademicRecord)
        .filter(AcademicRecord.student_id == student_id)
        .order_by(AcademicRecord.academic_year, AcademicRecord.course_name)
        .all()
    )
    return success_response(
        data=[AcademicRecordOut.model_validate(r) for r in records],
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/{student_id}/records", response_model=ApiResponse[AcademicRecordOut])
def add_academic_record(
    student_id: UUID,
    payload: AcademicRecordCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    student = _get_student_or_404(db, student_id, actor.institution_id)

    record = AcademicRecord(
        student_id=student.id,
        institution_id=actor.institution_id,
        course_code=payload.course_code.strip() if payload.course_code else None,
        course_name=sanitize_text(payload.course_name),
        credits=payload.credits,
        grade=payload.grade.strip().upper() if payload.grade else None,
        score=payload.score,
        semester=payload.semester.strip() if payload.semester else None,
        academic_year=payload.academic_year.strip() if payload.academic_year else None,
        created_by=actor.id,
    )
    db.add(record)
    write_audit_log(
        db,
        action="academic_record.add",
        target_type="student",
        target_id=str(student_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"course_name": record.course_name},
    )
    db.commit()
    db.refresh(record)
    return success_response(
        data=AcademicRecordOut.model_validate(record),
        request_id=getattr(request.state, "request_id", None),
    )


@router.delete("/{student_id}/records/{record_id}", response_model=ApiResponse[dict])
def delete_academic_record(
    student_id: UUID,
    record_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    _get_student_or_404(db, student_id, actor.institution_id)
    record = db.query(AcademicRecord).filter(
        AcademicRecord.id == record_id,
        AcademicRecord.student_id == student_id,
    ).first()
    if not record:
        raise HTTPException(status_code=404, detail="Academic record not found")
    db.delete(record)
    write_audit_log(
        db,
        action="academic_record.delete",
        target_type="student",
        target_id=str(student_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"record_id": str(record_id)},
    )
    db.commit()
    return success_response(
        data={"status": "deleted"},
        request_id=getattr(request.state, "request_id", None),
    )
