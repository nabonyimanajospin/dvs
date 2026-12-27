import logging
from datetime import date
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import local_today
from app.api.deps import require_compliant_roles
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
    StudentRegister,
    StudentListItem,
    StudentOut,
    StudentWorkspaceOut,
)
from app.services.student_numbers import next_student_number
from app.services.audit import write_audit_log
from app.services.institution_guards import require_institution_feature
from app.services.search_text import LIKE_ESCAPE, like_contains
from app.services.text_sanitizer import sanitize_text

router = APIRouter()
MAX_BULK_ROWS = 5000
MAX_BULK_CSV_BYTES = 5 * 1024 * 1024
# The longest a value can be before the database refuses it. Checked while the file is read, so a long value is
# reported against its row instead of failing the save.
_BULK_FIELD_LIMITS = {
    "student_number": 80, "full_name": 200, "program": 200, "department": 120, "level": 80, "phone": 30,
    "email": 200, "course_code": 30, "course_name": 200, "grade": 10, "semester": 30, "academic_year": 20,
}


def _get_student_or_404(db: Session, student_id: UUID, institution_id: UUID) -> Student:
    student = db.query(Student).filter(
        Student.id == student_id,
        Student.institution_id == institution_id,
    ).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


def _sees_sensitive_student_fields(db: Session, actor: User) -> bool:
    """The read-only auditor does not need a student's national id, birth date or phone number."""
    from app.services.user_access import get_effective_role

    return get_effective_role(db, actor) != UserRole.auditor


@router.get("", response_model=ApiResponse[dict])
def list_students(
    request: Request,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    safe_limit = max(1, min(limit, 200))
    safe_offset = max(0, offset)
    query = db.query(Student).filter(Student.institution_id == actor.institution_id)
    if search and search.strip():
        term = like_contains(search)
        query = query.filter(
            Student.full_name.ilike(term, escape=LIKE_ESCAPE)
            | Student.student_number.ilike(term, escape=LIKE_ESCAPE)
            | Student.email.ilike(term, escape=LIKE_ESCAPE)
            | Student.department.ilike(term, escape=LIKE_ESCAPE)
            | Student.program.ilike(term, escape=LIKE_ESCAPE)
        )
    total = query.count()
    students = query.order_by(Student.full_name).offset(safe_offset).limit(safe_limit).all()
    return success_response(
        data={
            "total": total,
            "limit": safe_limit,
            "offset": safe_offset,
            "items": [StudentListItem.model_validate(s) for s in students],
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("", response_model=ApiResponse[StudentOut])
def register_student(
    payload: StudentRegister,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True)
    typed_number = payload.student_number.strip() if payload.student_number else None
    if typed_number:
        existing = db.query(Student).filter(
            Student.institution_id == actor.institution_id,
            Student.student_number == typed_number,
        ).first()
        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"Student number '{typed_number}' is already registered in your institution.",
            )

    student = None
    # An automatic number is taken from the highest one in use; if two people register at the same
    # moment the database refuses the repeat and we simply take the next number.
    for attempt in range(5):
        number = typed_number or next_student_number(db, actor.institution_id)
        student = Student(
            institution_id=actor.institution_id,
            student_number=number,
            full_name=sanitize_text(payload.full_name),
            national_id=payload.national_id.strip() if payload.national_id else None,
            date_of_birth=payload.date_of_birth,
            email=payload.email.strip().lower(),
            phone=payload.phone.strip() if payload.phone else None,
            program=sanitize_text(payload.program),
            department=sanitize_text(payload.department) if payload.department else None,
            level=sanitize_text(payload.level),
            enrollment_year=payload.enrollment_year,
            graduation_year=payload.graduation_year,
            created_by=actor.id,
        )
        db.add(student)
        write_audit_log(
            db,
            action="student.create",
            target_type="student",
            target_id=number,
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"institution_id": str(actor.institution_id), "full_name": student.full_name,
                      "number_assigned_automatically": typed_number is None},
        )
        try:
            db.commit()
            break
        except IntegrityError:
            db.rollback()
            if typed_number or attempt == 4:
                raise HTTPException(status_code=409, detail="That student number is already in use. Please try again.") from None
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
    actor: User = Depends(require_compliant_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    student = _get_student_or_404(db, student_id, actor.institution_id)
    out = StudentOut.model_validate(student)
    if not _sees_sensitive_student_fields(db, actor):
        out.national_id = out.date_of_birth = out.phone = None
    return success_response(
        data=out,
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/{student_id}/workspace", response_model=ApiResponse[StudentWorkspaceOut])
def get_student_workspace(
    student_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(
        UserRole.institution_admin, UserRole.registrar, UserRole.auditor
    )),
):
    student = _get_student_or_404(db, student_id, actor.institution_id)
    sees_sensitive = _sees_sensitive_student_fields(db, actor)

    from app.models.document import Document
    from urllib.parse import quote
    
    docs = db.query(Document).filter(
        Document.student_id == student.id,
        Document.deleted_at.is_(None),
    ).order_by(Document.created_at.desc()).all()
    
    issued_documents = []
    for d in docs:
        issued_documents.append({
            "id": d.id,
            "public_document_id": d.public_document_id,
            "document_type": d.document_type,
            "status": d.status.value,
            "issue_year": d.issue_year,
            "grade_class": d.grade_class,
            "registered_at": d.created_at,
            # Stamped files are not served from a public folder; staff download them through the authenticated route.
            "pdf_url": f"/api/v1/documents/{quote(d.public_document_id, safe='')}/download" if d.stamped_pdf_key else None,
            "department": d.department,
        })
    
    return success_response(
        data={
            "profile": {
                "id": student.id,
                "student_number": student.student_number,
                "full_name": student.full_name,
                "national_id": student.national_id if sees_sensitive else None,
                "email": student.email,
                "phone": student.phone if sees_sensitive else None,
                "date_of_birth": student.date_of_birth if sees_sensitive else None,
                "program": student.program,
                "department": student.department,
                "level": student.level,
                "enrollment_year": student.enrollment_year,
                "graduation_year": student.graduation_year,
            },
            "academic_records": [AcademicRecordOut.model_validate(r) for r in student.academic_records],
            "issued_documents": issued_documents,
        },
        request_id=getattr(request.state, "request_id", None),
    )


@router.put("/{student_id}", response_model=ApiResponse[StudentOut])

def update_student(
    student_id: UUID,
    payload: StudentCreate,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True)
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

    previous_email = (student.email or "").strip().lower()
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
    new_email = (student.email or "").strip().lower()
    if new_email != previous_email:
        # The student's documents follow this address (it is what the holder portal signs in with), so a change
        # is recorded with both values and the old address is warned, without being shown the new one.
        write_audit_log(
            db,
            action="student.email_changed",
            target_type="student",
            target_id=str(student_id),
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"student_number": student.student_number, "old_email": previous_email or None, "new_email": new_email or None},
        )
        if previous_email:
            from app.models.institution import Institution
            from app.services.email_service import student_email_changed_notice
            from app.services.outbox_service import queue_transactional_email

            inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
            subject, body = student_email_changed_notice(student.full_name, inst.name if inst else "your institution")
            queue_transactional_email(
                db, recipient=previous_email, subject=subject, body=body,
                metadata={"type": "student_email_changed", "student_id": str(student_id)},
            )
    db.commit()
    db.refresh(student)
    return success_response(
        data=StudentOut.model_validate(student),
        request_id=getattr(request.state, "request_id", None),
    )


class StudentEmail(BaseModel):
    email: EmailStr = Field(max_length=200)


@router.post("/{student_id}/email", response_model=ApiResponse[dict])
def add_student_email(
    student_id: UUID,
    payload: StudentEmail,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    """Give an email to somebody who has none, without sending the rest of their record. An address that exists is
    changed only on the person's own page, where the old address is warned."""
    require_institution_feature(actor, has_students=True)
    student = (
        db.query(Student)
        .filter(Student.id == student_id, Student.institution_id == actor.institution_id)
        .with_for_update()
        .first()
    )
    if student is None:
        raise HTTPException(status_code=404, detail="Student not found")
    if (student.email or "").strip():
        raise HTTPException(status_code=409, detail="This person already has an email. Change it on their page in the student register.")
    student.email = payload.email.strip().lower()
    write_audit_log(
        db,
        action="student.email_changed",
        target_type="student",
        target_id=str(student_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
        metadata={"student_number": student.student_number, "old_email": None, "new_email": student.email},
    )
    db.commit()
    return success_response(
        data={"id": str(student.id), "student_number": student.student_number, "full_name": student.full_name, "email": student.email},
        request_id=getattr(request.state, "request_id", None),
    )


# ── Bulk Student Import ──────────────────────────────────────────────────────

@router.get("/bulk/template")
def download_student_bulk_template():
    import csv as _csv
    import io as _io

    from fastapi.responses import StreamingResponse as _SR
    output = _io.StringIO()
    writer = _csv.writer(output)
    writer.writerow([
        "student_number", "full_name", "program", "department",
        "level", "enrollment_year", "graduation_year",
        "email", "phone", "date_of_birth",
        "course_code", "course_name", "credits", "grade", "score",
        "semester", "academic_year",
    ])
    writer.writerow(["22001234", "Jean Pierre Habimana", "BSc Computer Science", "School of Computing", "Undergraduate", "2022", "2026", "jean@example.com", "+250700000001", "2002-04-12", "CS301", "Database Systems", "3", "A", "85", "Semester 1", "2025-2026"])
    writer.writerow(["22001234", "Jean Pierre Habimana", "BSc Computer Science", "School of Computing", "Undergraduate", "2022", "2026", "jean@example.com", "+250700000001", "2002-04-12", "CS302", "Networking", "3", "B+", "78", "Semester 1", "2025-2026"])
    writer.writerow(["22001235", "Marie Claire Uwase", "BSc Information Technology", "School of Computing", "Undergraduate", "2022", "", "marie@example.com", "", "2001-09-03", "CS301", "Database Systems", "3", "A", "90", "Semester 1", "2025-2026"])
    output.seek(0)
    return _SR(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=dvs_students_bulk_template.csv"},
    )


@router.post("/bulk")
def bulk_import_students(
    request: Request,
    csv_file: UploadFile = File(...),
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True)
    import csv as _csv
    import io as _io

    REQUIRED = {"student_number", "full_name"}
    request_id = getattr(request.state, "request_id", None)

    raw = csv_file.file.read(MAX_BULK_CSV_BYTES + 1)
    if len(raw) > MAX_BULK_CSV_BYTES:
        raise HTTPException(status_code=413, detail=f"The CSV file is larger than {MAX_BULK_CSV_BYTES // (1024 * 1024)} MB.")
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(
            status_code=400,
            detail="The CSV file must be saved as UTF-8. In Excel choose 'CSV UTF-8 (Comma delimited)'.",
        ) from None
    reader = _csv.DictReader(_io.StringIO(content))

    if not reader.fieldnames:
        return success_response(
            data={"total": 0, "created_students": 0, "updated_students": 0, "records_added": 0, "failed": [{"row": 0, "error": "CSV is empty or has no headers"}]},
            request_id=request_id,
        )

    missing = REQUIRED - {f.strip().lower() for f in reader.fieldnames}
    if missing:
        return success_response(
            data={"total": 0, "created_students": 0, "updated_students": 0, "records_added": 0, "failed": [{"row": 0, "error": f"Missing required columns: {', '.join(sorted(missing))}"}]},
            request_id=request_id,
        )

    rows = list(reader)
    if len(rows) > MAX_BULK_ROWS:
        raise HTTPException(
            status_code=413,
            detail=f"Bulk import exceeds the maximum of {MAX_BULK_ROWS} rows per file.",
        )

    # Parse all rows first — collect errors before touching DB
    parsed: list[dict] = []
    failed: list[dict] = []
    current_year = local_today().year

    for row_num, raw in enumerate(rows, start=1):
        row = {k.strip().lower(): (v or "").strip() for k, v in raw.items() if k}
        student_number = row.get("student_number", "")
        full_name = row.get("full_name", "")

        if not student_number:
            failed.append({"row": row_num, "error": "student_number is required"}); continue
        if not full_name:
            failed.append({"row": row_num, "error": "full_name is required"}); continue
        too_long = next((name for name, limit in _BULK_FIELD_LIMITS.items() if len(row.get(name, "")) > limit), None)
        if too_long:
            failed.append({"row": row_num, "error": f"{too_long} must be {_BULK_FIELD_LIMITS[too_long]} characters or fewer"}); continue

        email = None
        if row.get("email"):
            try:
                email = validate_email(row["email"], check_deliverability=False).normalized.lower()
            except EmailNotValidError:
                failed.append({"row": row_num, "error": "email is invalid"}); continue

        date_of_birth = None
        if row.get("date_of_birth"):
            try:
                date_of_birth = date.fromisoformat(row["date_of_birth"])
            except ValueError:
                failed.append({"row": row_num, "error": "date_of_birth must be YYYY-MM-DD"}); continue
            if date_of_birth > local_today():
                failed.append({"row": row_num, "error": "date_of_birth cannot be in the future"}); continue

        enrollment_year = None
        if row.get("enrollment_year"):
            if not row["enrollment_year"].isdigit():
                failed.append({"row": row_num, "error": "enrollment_year must be a number"}); continue
            enrollment_year = int(row["enrollment_year"])
            max_enrollment = current_year + 1
            if enrollment_year < 1900 or enrollment_year > max_enrollment:
                failed.append({
                    "row": row_num,
                    "error": f"enrollment_year must be between 1900 and {max_enrollment}",
                })
                continue

        graduation_year = None
        if row.get("graduation_year"):
            if not row["graduation_year"].isdigit():
                failed.append({"row": row_num, "error": "graduation_year must be a number"}); continue
            graduation_year = int(row["graduation_year"])
            if graduation_year < 1900 or graduation_year > current_year + 10:
                failed.append({"row": row_num, "error": f"graduation_year must be between 1900 and {current_year + 10}"}); continue
        if enrollment_year and graduation_year and graduation_year < enrollment_year:
            failed.append({"row": row_num, "error": "graduation_year cannot be before enrollment_year"}); continue

        credits = None
        if row.get("credits"):
            try: credits = int(row["credits"])
            except ValueError: failed.append({"row": row_num, "error": "credits must be a whole number"}); continue
            if credits < 0 or credits > 100:
                failed.append({"row": row_num, "error": "credits must be between 0 and 100"}); continue

        score = None
        if row.get("score"):
            try: score = float(row["score"])
            except ValueError: failed.append({"row": row_num, "error": "score must be a number"}); continue
            if score < 0 or score > 100:
                failed.append({"row": row_num, "error": "score must be between 0 and 100"}); continue

        parsed.append({
            "row": row_num,
            "student_number": student_number,
            "full_name": full_name,
            "program": row.get("program") or None,
            "department": row.get("department") or None,
            "level": row.get("level") or None,
            "email": email,
            "phone": row.get("phone") or None,
            "date_of_birth": date_of_birth,
            "enrollment_year": enrollment_year,
            "graduation_year": graduation_year,
            "course_code": row.get("course_code") or None,
            "course_name": row.get("course_name") or None,
            "credits": credits,
            "grade": row.get("grade") or None,
            "score": score,
            "semester": row.get("semester") or None,
            "academic_year": row.get("academic_year") or None,
        })

    total_rows = len(parsed) + len(failed)



    # Group rows by student_number — one student may span multiple rows (one per course)
    from collections import defaultdict as _dd
    student_rows: dict[str, list[dict]] = _dd(list)
    for p in parsed:
        student_rows[p["student_number"]].append(p)

    created_students = 0
    updated_students = 0
    records_added = 0
    db_failed: list[dict] = []

    for student_number, rows in student_rows.items():
        first = rows[0]
        created = updated = added = 0
        try:
            # A savepoint per student: if this one fails only this one is undone, never the students before it.
            with db.begin_nested():
                # Upsert student: create if not exists, update profile if exists
                existing = db.query(Student).filter(
                    Student.institution_id == actor.institution_id,
                    Student.student_number == student_number,
                ).first()

                if not existing:
                    existing = Student(
                        institution_id=actor.institution_id,
                        student_number=student_number,
                        full_name=sanitize_text(first["full_name"]),
                        date_of_birth=first["date_of_birth"],
                        email=first["email"],
                        phone=first["phone"],
                        program=sanitize_text(first["program"]) if first["program"] else None,
                        department=sanitize_text(first["department"]) if first["department"] else None,
                        level=sanitize_text(first["level"]) if first["level"] else None,
                        enrollment_year=first["enrollment_year"],
                        graduation_year=first["graduation_year"],
                        created_by=actor.id,
                    )
                    db.add(existing)
                    db.flush()  # get the id without committing
                    created = 1
                else:
                    # Update profile fields only if they were blank before
                    if first["program"] and not existing.program:
                        existing.program = sanitize_text(first["program"])
                    if first["department"] and not existing.department:
                        existing.department = sanitize_text(first["department"])
                    if first["level"] and not existing.level:
                        existing.level = sanitize_text(first["level"])
                    if first["email"] and not existing.email:
                        existing.email = first["email"]
                    if first["phone"] and not existing.phone:
                        existing.phone = first["phone"]
                    if first["date_of_birth"] and not existing.date_of_birth:
                        existing.date_of_birth = first["date_of_birth"]
                    if first["enrollment_year"] and not existing.enrollment_year:
                        existing.enrollment_year = first["enrollment_year"]
                    if first["graduation_year"] and not existing.graduation_year:
                        existing.graduation_year = first["graduation_year"]
                    updated = 1

                # Add academic records — skip if course_name is blank
                for row in rows:
                    if not row["course_name"]:
                        continue
                    # Skip duplicates: same student + course_name + academic_year
                    already = db.query(AcademicRecord).filter(
                        AcademicRecord.student_id == existing.id,
                        AcademicRecord.course_name == row["course_name"],
                        AcademicRecord.academic_year == row["academic_year"],
                    ).first()
                    if already:
                        continue
                    db.add(AcademicRecord(
                        student_id=existing.id,
                        institution_id=actor.institution_id,
                        course_code=row["course_code"],
                        course_name=sanitize_text(row["course_name"]),
                        credits=row["credits"],
                        grade=row["grade"].upper() if row["grade"] else None,
                        score=row["score"],
                        semester=row["semester"],
                        academic_year=row["academic_year"],
                        created_by=actor.id,
                    ))
                    added += 1
                db.flush()  # a value the database refuses fails here, inside the savepoint
        except Exception:
            logging.getLogger(__name__).exception("Student bulk import: row %s could not be saved", first["row"])
            db_failed.append({"row": first["row"], "error": "This student could not be saved. Check the values in this row."})
            continue
        # Counted only now, once the student is really saved.
        created_students += created
        updated_students += updated
        records_added += added

    if created_students > 0 or updated_students > 0 or records_added > 0:
        try:
            write_audit_log(
                db,
                action="student.bulk_import",
                target_type="student",
                target_id=None,
                actor_user_id=actor.id,
                actor_role=actor.role.value,
                metadata={
                    "institution_id": str(actor.institution_id),
                    "created": created_students,
                    "updated": updated_students,
                    "records_added": records_added,
                },
            )
            db.commit()
        except Exception as exc:
            db.rollback()
            return success_response(
                data={"total": total_rows, "created_students": 0, "updated_students": 0, "records_added": 0, "failed": [{"row": 0, "error": str(exc)}]},
                request_id=request_id,
            )

    all_failed = failed + sorted(db_failed, key=lambda x: x["row"])
    return success_response(
        data={
            "total": total_rows,
            "created_students": created_students,
            "updated_students": updated_students,
            "records_added": records_added,
            "failed": all_failed,
        },
        request_id=request_id,
    )


# ── Academic Records ──────────────────────────────────────────────────────────

@router.get("/{student_id}/records", response_model=ApiResponse[list[AcademicRecordOut]])
def list_academic_records(
    student_id: UUID,
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(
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
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True, has_courses=True)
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
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True, has_courses=True)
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


@router.post("/{student_id}/records/bulk", response_model=ApiResponse[list[AcademicRecordOut]])
def bulk_save_academic_records(
    student_id: UUID,
    payload: list[AcademicRecordCreate],
    request: Request,
    db: Session = Depends(get_db),
    actor: User = Depends(require_compliant_roles(UserRole.institution_admin, UserRole.registrar)),
):
    require_institution_feature(actor, has_students=True, has_courses=True)
    student = _get_student_or_404(db, student_id, actor.institution_id)

    db.begin_nested()
    try:
        # Delete existing academic records
        db.query(AcademicRecord).filter(AcademicRecord.student_id == student_id).delete()

        # Insert new records
        inserted_records = []
        for r in payload:
            if not r.course_name.strip():
                continue
            record = AcademicRecord(
                student_id=student.id,
                institution_id=actor.institution_id,
                course_code=r.course_code.strip() if r.course_code else None,
                course_name=sanitize_text(r.course_name),
                credits=r.credits,
                grade=r.grade.strip().upper() if r.grade else None,
                score=r.score,
                semester=r.semester.strip() if r.semester else None,
                academic_year=r.academic_year.strip() if r.academic_year else None,
                created_by=actor.id,
            )
            db.add(record)
            inserted_records.append(record)

        db.flush()

        write_audit_log(
            db,
            action="academic_record.bulk_save",
            target_type="student",
            target_id=str(student_id),
            actor_user_id=actor.id,
            actor_role=actor.role.value,
            metadata={"count": len(inserted_records)},
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Failed to save academic records: {exc}") from exc

    # Reload records sorted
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

