from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from sqlalchemy.orm import Session
from datetime import datetime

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
        "course_code", "course_name", "credits", "grade", "score",
        "semester", "academic_year",
    ])
    writer.writerow(["22001234", "Jean Pierre Habimana", "BSc Computer Science", "School of Computing", "Undergraduate", "2022", "2026", "CS301", "Database Systems", "3", "A", "85", "Semester 1", "2025-2026"])
    writer.writerow(["22001234", "Jean Pierre Habimana", "BSc Computer Science", "School of Computing", "Undergraduate", "2022", "2026", "CS302", "Networking", "3", "B+", "78", "Semester 1", "2025-2026"])
    writer.writerow(["22001235", "Marie Claire Uwase", "BSc Information Technology", "School of Computing", "Undergraduate", "2022", "", "CS301", "Database Systems", "3", "A", "90", "Semester 1", "2025-2026"])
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
    actor: User = Depends(require_roles(UserRole.institution_admin, UserRole.registrar)),
):
    import csv as _csv
    import io as _io

    REQUIRED = {"student_number", "full_name"}
    request_id = getattr(request.state, "request_id", None)

    content = csv_file.file.read().decode("utf-8-sig")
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

    # Parse all rows first — collect errors before touching DB
    parsed: list[dict] = []
    failed: list[dict] = []
    current_year = datetime.now().year

    for row_num, raw in enumerate(reader, start=1):
        row = {k.strip().lower(): (v or "").strip() for k, v in raw.items() if k}
        student_number = row.get("student_number", "")
        full_name = row.get("full_name", "")

        if not student_number:
            failed.append({"row": row_num, "error": "student_number is required"}); continue
        if not full_name:
            failed.append({"row": row_num, "error": "full_name is required"}); continue

        enrollment_year = None
        if row.get("enrollment_year"):
            if not row["enrollment_year"].isdigit():
                failed.append({"row": row_num, "error": "enrollment_year must be a number"}); continue
            enrollment_year = int(row["enrollment_year"])

        graduation_year = None
        if row.get("graduation_year"):
            if not row["graduation_year"].isdigit():
                failed.append({"row": row_num, "error": "graduation_year must be a number"}); continue
            graduation_year = int(row["graduation_year"])

        credits = None
        if row.get("credits"):
            try: credits = int(row["credits"])
            except ValueError: failed.append({"row": row_num, "error": "credits must be a whole number"}); continue

        score = None
        if row.get("score"):
            try: score = float(row["score"])
            except ValueError: failed.append({"row": row_num, "error": "score must be a number"}); continue

        parsed.append({
            "row": row_num,
            "student_number": student_number,
            "full_name": full_name,
            "program": row.get("program") or None,
            "department": row.get("department") or None,
            "level": row.get("level") or None,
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

    if failed:
        return success_response(
            data={"total": total_rows, "created_students": 0, "updated_students": 0, "records_added": 0, "failed": failed},
            request_id=request_id,
        )

    # Group rows by student_number — one student may span multiple rows (one per course)
    from collections import defaultdict as _dd
    student_rows: dict[str, list[dict]] = _dd(list)
    for p in parsed:
        student_rows[p["student_number"]].append(p)

    created_students = 0
    updated_students = 0
    records_added = 0

    try:
        for student_number, rows in student_rows.items():
            first = rows[0]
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
                    program=sanitize_text(first["program"]) if first["program"] else None,
                    department=sanitize_text(first["department"]) if first["department"] else None,
                    level=sanitize_text(first["level"]) if first["level"] else None,
                    enrollment_year=first["enrollment_year"],
                    graduation_year=first["graduation_year"],
                    created_by=actor.id,
                )
                db.add(existing)
                db.flush()  # get the id without committing
                created_students += 1
            else:
                # Update profile fields only if they were blank before
                if first["program"] and not existing.program:
                    existing.program = sanitize_text(first["program"])
                if first["department"] and not existing.department:
                    existing.department = sanitize_text(first["department"])
                if first["level"] and not existing.level:
                    existing.level = sanitize_text(first["level"])
                if first["enrollment_year"] and not existing.enrollment_year:
                    existing.enrollment_year = first["enrollment_year"]
                if first["graduation_year"] and not existing.graduation_year:
                    existing.graduation_year = first["graduation_year"]
                updated_students += 1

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
                records_added += 1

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

    return success_response(
        data={
            "total": total_rows,
            "created_students": created_students,
            "updated_students": updated_students,
            "records_added": records_added,
            "failed": [],
        },
        request_id=request_id,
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
