"""Save a certificate batch, read its files, and record match decisions.

The analysis job opens its own database session and reloads the user by id.
Official documents are not created here.
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, inspect, or_
from sqlalchemy.orm import Session

from app.models.certificate_batch import (
    BatchFile,
    BatchItem,
    BatchItemEvent,
    BatchRecipient,
    CertificateBatch,
)
from app.models.document import Document
from app.models.enums import UserRole
from app.models.student import Student
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.batch_limits import (
    BATCH_DRAFT_TTL_DAYS,
    BATCH_HEARTBEAT_STALE_SECONDS,
    BATCH_MAX_RECIPIENTS,
    assert_batch_allowed,
)
from app.services.batch_matching import (
    MatchDecision,
    RecipientView,
    match_certificate,
    prepare_recipients,
    name_tokens,
)
from app.services.batch_recipients import (
    ExistingStudent,
    LineProblem,
    RecipientDraft,
    classify_recipients,
    parse_recipient_csv,
)
from app.services.batch_text import extract_pdf_batch
from app.services.batch_zip import ZipReport
from app.services.billing_service import assert_batch_fits_plan
from app.services.bulk_document_service import (
    ALLOWED_DOCUMENT_TYPES,
    bulk_result,
    register_bulk_documents,
)
from app.services.search_text import LIKE_ESCAPE, like_contains
from app.services.storage import storage
from app.services.trial_service import check_batch_fits

logger = logging.getLogger(__name__)

_EDITABLE = {"draft", "needs_attention", "ready"}
_MATCHED = ("auto_confirmed", "confirmed")
_NEED_CONFIRMING = ("needs_confirmation", "possible", "conflict")
_NEED_PERSON = ("unresolved",)
_LEFT_OUT = ("excluded",)
_EVIDENCE = {"full_transcript", "training_record", "completion", "attendance", "membership", "clearance", "none"}
_DEPARTMENT_WARNING = "Add a department before registration. It can be set on the batch or on the recipient."


class _AnalysisStopped(Exception):
    pass


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _role(actor: User) -> str:
    role = actor.role
    return role.value if hasattr(role, "value") else str(role)


def _touch(batch: CertificateBatch) -> None:
    batch.version += 1
    batch.updated_at = _now()


def _check_version(batch: CertificateBatch, expected_version: int | None) -> None:
    if expected_version is not None and expected_version != batch.version:
        raise HTTPException(status_code=409, detail="This batch was updated somewhere else. Reload it and try again.")


def _require_editable(batch: CertificateBatch) -> None:
    if batch.status == "analyzing":
        raise HTTPException(status_code=409, detail="This batch is still being read. Wait for it to finish.")
    if batch.status not in _EDITABLE:
        raise HTTPException(status_code=400, detail="This batch can no longer be changed.")


def _require_nothing_registered(db: Session, batch: CertificateBatch) -> None:
    """New files or a new list start the matching again, which would lose track of what is already issued."""
    if db.query(BatchItem.id).filter(BatchItem.batch_id == batch.id, BatchItem.registered_document_id.isnot(None)).first():
        raise HTTPException(status_code=400, detail="Some documents of this batch are already registered. Finish the others here, and start a new batch for new files.")


def require_batch(db: Session, batch_id: UUID, institution_id: UUID) -> CertificateBatch:
    batch = db.get(CertificateBatch, batch_id)
    if batch is None or batch.institution_id != institution_id:
        raise HTTPException(status_code=404, detail="Batch not found.")
    return batch


def check_document_type(value: str) -> str:
    code = (value or "").strip().upper()
    if code not in ALLOWED_DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="Certificate type must be DEG, TRN, CRS, LIC, or CRT.")
    return code


def check_issue_year(value: int | None) -> int:
    year = value if value is not None else _now().year
    current = _now().year
    if year < 1900 or year > current:
        raise HTTPException(status_code=400, detail="Issue year must be between 1900 and this year.")
    return year


def check_evidence(value: str | None) -> str:
    evidence = (value or "full_transcript").strip()
    if evidence not in _EVIDENCE:
        raise HTTPException(status_code=400, detail="Evidence type is not valid.")
    return evidence


def registration_field_sources() -> dict:
    """Where each create_document_record field comes from.

    Required by that function: holder_name, document_type, department, issue_year.
    grade_class may be empty. evidence_type defaults to full_transcript.
    Issue year must be from 1900 through the current year. An empty department
    string is not rejected there, so this batch warns and registration must
    refuse it later.
    """
    return {
        "holder_name": "recipient full name",
        "document_type": "recipient column, otherwise the batch default",
        "department": "recipient column, otherwise the batch default",
        "issue_year": "recipient column, otherwise the batch default",
        "grade_class": "recipient column, otherwise the batch default; optional",
        "evidence_type": "recipient column, otherwise the batch default, otherwise full_transcript",
    }


def resolved_fields(batch: CertificateBatch, recipient: BatchRecipient | None) -> dict:
    department = ""
    grade = batch.default_grade_class
    issue_year = batch.default_issue_year
    document_type = batch.default_document_type
    evidence = batch.default_evidence_type or "full_transcript"
    if recipient is not None:
        if recipient.department:
            department = recipient.department
        elif batch.default_department:
            department = batch.default_department
        if recipient.grade_class:
            grade = recipient.grade_class
        if recipient.issue_year:
            issue_year = recipient.issue_year
        if recipient.document_type:
            document_type = recipient.document_type
        if recipient.evidence_type:
            evidence = recipient.evidence_type
    elif batch.default_department:
        department = batch.default_department
    return {
        "document_type": document_type,
        "department": department[:120],
        "grade_class": grade,
        "issue_year": issue_year,
        "evidence_type": evidence,
    }


def _audit(db: Session, action: str, batch: CertificateBatch, actor: User | None, metadata: dict | None = None) -> None:
    write_audit_log(
        db,
        action=action,
        target_type="certificate_batch",
        target_id=str(batch.id),
        actor_user_id=actor.id if actor is not None else batch.created_by,
        actor_role=_role(actor) if actor is not None else "system",
        metadata=metadata or {},
    )


def create_batch(
    db: Session,
    actor: User,
    *,
    name: str,
    default_document_type: str,
    default_department: str = "",
    default_issue_year: int | None = None,
    default_grade_class: str | None = None,
    default_evidence_type: str | None = None,
    notify_holders: bool = True,
) -> CertificateBatch:
    clean_name = (name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="The batch needs a name.")
    batch = CertificateBatch(
        id=uuid.uuid4(),
        institution_id=actor.institution_id,
        created_by=actor.id,
        name=clean_name[:200],
        status="draft",
        version=1,
        default_document_type=check_document_type(default_document_type),
        default_evidence_type=check_evidence(default_evidence_type),
        default_department=(default_department or "").strip()[:120],
        default_issue_year=check_issue_year(default_issue_year),
        default_grade_class=(default_grade_class or "").strip()[:80] or None,
        notify_holders=bool(notify_holders),
        expires_at=_now() + timedelta(days=BATCH_DRAFT_TTL_DAYS),
        upload_notices=[],
        created_at=_now(),
        updated_at=_now(),
    )
    db.add(batch)
    db.flush()
    _audit(db, "batch.create", batch, actor, {"name": batch.name})
    db.commit()
    db.refresh(batch)
    return batch


def update_batch(db: Session, batch: CertificateBatch, actor: User, changes: dict, expected_version: int | None) -> bool:
    _check_version(batch, expected_version)
    _require_editable(batch)
    structural = False
    if "name" in changes and changes["name"] is not None:
        clean = str(changes["name"]).strip()
        if not clean:
            raise HTTPException(status_code=400, detail="The batch needs a name.")
        batch.name = clean[:200]
    if "notify_holders" in changes and changes["notify_holders"] is not None:
        batch.notify_holders = bool(changes["notify_holders"])
    if "default_document_type" in changes and changes["default_document_type"]:
        batch.default_document_type = check_document_type(changes["default_document_type"])
        structural = True
    if "default_evidence_type" in changes and changes["default_evidence_type"]:
        batch.default_evidence_type = check_evidence(changes["default_evidence_type"])
        structural = True
    if "default_department" in changes and changes["default_department"] is not None:
        batch.default_department = str(changes["default_department"]).strip()[:120]
        structural = True
    if "default_issue_year" in changes and changes["default_issue_year"] is not None:
        batch.default_issue_year = check_issue_year(int(changes["default_issue_year"]))
        structural = True
    if "default_grade_class" in changes:
        raw = changes["default_grade_class"]
        batch.default_grade_class = (str(raw).strip()[:80] or None) if raw else None
        structural = True
    rerun = structural and db.query(BatchFile.id).filter(BatchFile.batch_id == batch.id).first() is not None
    if rerun:
        batch.status = "analyzing"
        batch.heartbeat_at = _now()
        batch.analysis_error = None
    _touch(batch)
    db.commit()
    return rerun


def _clear_match_rows(db: Session, batch_id: UUID) -> None:
    db.query(BatchItemEvent).filter(BatchItemEvent.batch_id == batch_id).delete(synchronize_session=False)
    db.query(BatchItem).filter(BatchItem.batch_id == batch_id).delete(synchronize_session=False)


def drafts_from_existing(db: Session, institution_id: UUID, student_ids: list[UUID]) -> tuple[list[RecipientDraft], list[LineProblem]]:
    """Copy selected register rows. Does not insert or update students."""
    drafts: list[RecipientDraft] = []
    problems: list[LineProblem] = []
    for student_id in student_ids:
        student = (
            db.query(Student)
            .filter(Student.id == student_id, Student.institution_id == institution_id)
            .first()
        )
        if student is None:
            problems.append(LineProblem(0, "unknown_student", "One selected student is not on this institution's register."))
            continue
        tokens = name_tokens(student.full_name)
        drafts.append(
            RecipientDraft(
                full_name=student.full_name,
                normalized_name=" ".join(tokens),
                student_number=student.student_number,
                email=student.email,
                programme=student.program,
                department=student.department,
                source="register",
                recognized_student_id=str(student.id),
            )
        )
    return drafts, problems


def _problem_dicts(problems: list[LineProblem]) -> list[dict]:
    return [{"line": problem.line, "code": problem.code, "message": problem.message} for problem in problems]


def save_recipients(
    db: Session,
    batch: CertificateBatch,
    actor: User,
    *,
    csv_bytes: bytes | None,
    student_ids: list[UUID],
    expected_version: int | None,
) -> dict:
    _check_version(batch, expected_version)
    _require_editable(batch)
    _require_nothing_registered(db, batch)
    drafts: list[RecipientDraft] = []
    problems: list[LineProblem] = []
    notice = None
    if csv_bytes:
        try:
            parsed, parse_problems, notice = parse_recipient_csv(csv_bytes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if len(parse_problems) == 1 and parse_problems[0].code == "header":
            raise HTTPException(status_code=400, detail=parse_problems[0].message)
        existing_rows = db.query(Student).filter(Student.institution_id == actor.institution_id).all()
        existing = [
            ExistingStudent(
                id=str(row.id),
                student_number=row.student_number,
                full_name=row.full_name,
                email=row.email,
                department=row.department,
            )
            for row in existing_rows
        ]
        problems.extend(parse_problems)
        problems.extend(classify_recipients(parsed, existing))
        drafts.extend(parsed)
    if student_ids:
        selected, selected_problems = drafts_from_existing(db, actor.institution_id, student_ids)
        drafts.extend(selected)
        problems.extend(selected_problems)
    if len(drafts) > BATCH_MAX_RECIPIENTS:
        raise HTTPException(status_code=400, detail=f"A batch can list {BATCH_MAX_RECIPIENTS} recipients.")

    _clear_match_rows(db, batch.id)
    db.query(BatchRecipient).filter(BatchRecipient.batch_id == batch.id).delete(synchronize_session=False)
    db.flush()
    for draft in drafts:
        db.add(
            BatchRecipient(
                id=uuid.uuid4(),
                batch_id=batch.id,
                institution_id=batch.institution_id,
                full_name=draft.full_name[:200],
                normalized_name=draft.normalized_name[:200],
                student_number=draft.student_number,
                email=draft.email,
                programme=(draft.programme or None),
                department=(draft.department or None),
                grade_class=(draft.grade_class or None),
                issue_year=draft.issue_year,
                document_type=draft.document_type,
                evidence_type=draft.evidence_type,
                file_name=draft.file_name,
                source=draft.source,
                source_line=draft.source_line,
                conflict_code=draft.conflict_code,
                conflict_detail=draft.conflict_detail,
                recognized_student_id=UUID(draft.recognized_student_id) if draft.recognized_student_id else None,
                created_at=_now(),
            )
        )
    has_files = db.query(BatchFile.id).filter(BatchFile.batch_id == batch.id).first() is not None
    if has_files:
        batch.status = "analyzing"
        batch.heartbeat_at = _now()
        batch.analysis_error = None
    else:
        batch.status = "draft"
    _touch(batch)
    _audit(
        db,
        "batch.recipients_uploaded",
        batch,
        actor,
        {"rows": len(drafts), "problems": len(problems)},
    )
    db.commit()
    return {
        "accepted": sum(1 for draft in drafts if not draft.conflict_code),
        "problems": _problem_dicts(problems),
        "encoding_notice": notice,
        "version": batch.version,
        "status": batch.status,
        "analysis_started": has_files,
    }


def _hash_already_registered(db: Session, institution_id: UUID, digest: str) -> bool:
    return (
        db.query(Document.id)
        .filter(
            Document.institution_id == institution_id,
            Document.deleted_at.is_(None),
            or_(Document.file_sha256 == digest, Document.stamped_file_sha256 == digest),
        )
        .first()
        is not None
    )


def purge_unregistered_files(db: Session, batch: CertificateBatch) -> None:
    registered = {
        row.file_id
        for row in db.query(BatchItem.file_id).filter(
            BatchItem.batch_id == batch.id,
            BatchItem.registered_document_id.isnot(None),
        )
    }
    backend = storage()
    for row in db.query(BatchFile).filter(BatchFile.batch_id == batch.id):
        if row.id in registered:
            continue
        if row.storage_key:
            try:
                backend.delete(row.storage_key)
            except Exception:
                logger.exception("Could not delete an unregistered batch file")
            row.storage_key = None
        row.extracted_text = None


def save_files(
    db: Session,
    batch: CertificateBatch,
    actor: User,
    report: ZipReport,
    *,
    expected_version: int | None,
) -> dict:
    _check_version(batch, expected_version)
    _require_editable(batch)
    _require_nothing_registered(db, batch)
    seen: dict[str, str] = {}
    accepted = []
    skipped = list(report.skipped)
    for member in report.accepted:
        digest = hashlib.sha256(member.data).hexdigest()
        if digest in seen:
            skipped.append({"filename": member.filename, "reason": f"Same file as {seen[digest]}."})
            continue
        seen[digest] = member.filename
        accepted.append((member, digest))

    purge_unregistered_files(db, batch)
    _clear_match_rows(db, batch.id)
    db.query(BatchFile).filter(BatchFile.batch_id == batch.id).delete(synchronize_session=False)
    db.flush()

    backend = storage()
    saved = []
    for member, digest in accepted:
        file_id = uuid.uuid4()
        key = f"batches/{batch.institution_id}/{batch.id}/{file_id}.pdf"
        backend.save(key, member.data)
        row = BatchFile(
            id=file_id,
            batch_id=batch.id,
            institution_id=batch.institution_id,
            original_filename=member.filename,
            storage_key=key,
            sha256=digest,
            size_bytes=len(member.data),
            text_status="pending",
            already_registered=_hash_already_registered(db, batch.institution_id, digest),
            created_at=_now(),
        )
        db.add(row)
        saved.append({"id": str(file_id), "filename": member.filename})
    batch.upload_notices = skipped
    if saved:
        batch.status = "analyzing"
        batch.heartbeat_at = _now()
        batch.analysis_error = None
    _touch(batch)
    _audit(db, "batch.files_uploaded", batch, actor, {"files": len(saved), "skipped": len(skipped)})
    db.commit()
    return {
        "accepted": saved,
        "skipped": skipped,
        "version": batch.version,
        "status": batch.status,
        "analysis_started": bool(saved),
    }


def cancel_batch(db: Session, batch: CertificateBatch, actor: User) -> CertificateBatch:
    if batch.status in {"cancelled", "expired", "completed", "completed_with_errors", "registering"}:
        raise HTTPException(status_code=400, detail="This batch can no longer be cancelled.")
    batch.status = "cancelled"
    batch.cancelled_at = _now()
    purge_unregistered_files(db, batch)
    _touch(batch)
    _audit(db, "batch.cancelled", batch, actor, {})
    db.commit()
    db.refresh(batch)
    return batch


def _views(recipients: list[BatchRecipient]) -> list[RecipientView]:
    return [
        RecipientView(
            id=str(row.id),
            full_name=row.full_name,
            student_number=row.student_number,
            file_name=row.file_name,
        )
        for row in recipients
        if not row.conflict_code
    ]


def _slot_conflict(decision: MatchDecision, recipient_id: str) -> MatchDecision:
    return MatchDecision(
        status="conflict",
        tier=decision.tier,
        method=decision.method,
        reason="This person already has this certificate type in the batch.",
        detail="",
        recipient_id=None,
        candidate_ids=[recipient_id],
    )


def _run_analysis(db: Session, batch: CertificateBatch, actor: User) -> None:
    batch.status = "analyzing"
    batch.heartbeat_at = _now()
    batch.analysis_error = None
    db.commit()

    def tick() -> None:
        current = db.get(CertificateBatch, batch.id)
        if current is None or current.status in {"cancelled", "expired"}:
            raise _AnalysisStopped()
        batch.heartbeat_at = _now()
        db.commit()

    files = (
        db.query(BatchFile)
        .filter(BatchFile.batch_id == batch.id, BatchFile.storage_key.isnot(None))
        .order_by(BatchFile.created_at.asc())
        .all()
    )
    recipients = db.query(BatchRecipient).filter(BatchRecipient.batch_id == batch.id).all()
    by_id = {str(row.id): row for row in recipients}
    # Normalised and indexed once for the whole batch, not once per certificate.
    views = prepare_recipients(_views(recipients))
    backend = storage()
    blobs: list[bytes] = []
    live: list[BatchFile] = []
    for row in files:
        try:
            blobs.append(backend.read(row.storage_key or ""))
            live.append(row)
        except Exception:
            row.text_status = "unreadable"
            row.extracted_text = None
    readings = extract_pdf_batch(blobs, on_tick=tick) if blobs else []
    _clear_match_rows(db, batch.id)
    db.flush()
    used: set[tuple[str, str]] = set()
    needs_attention = False
    for row, reading in zip(live, readings):
        text_status = reading.get("text_status") or "unreadable"
        row.page_count = reading.get("pages") or None
        row.text_status = text_status
        row.extracted_text = reading.get("text") or None
        decision = match_certificate(reading.get("text") or "", row.original_filename, views, text_status=text_status)
        recipient = by_id.get(decision.recipient_id or "")
        fields = resolved_fields(batch, recipient)
        if decision.status == "auto_confirmed" and decision.recipient_id:
            slot = (decision.recipient_id, fields["document_type"])
            if slot in used:
                decision = _slot_conflict(decision, decision.recipient_id)
                recipient = None
                fields = resolved_fields(batch, None)
            else:
                used.add(slot)
        warnings: list[str] = []
        if not fields["department"]:
            warnings.append(_DEPARTMENT_WARNING)
        if row.already_registered:
            warnings.append("This file was registered before.")
        if decision.status != "auto_confirmed":
            needs_attention = True
        item = BatchItem(
            id=uuid.uuid4(),
            batch_id=batch.id,
            institution_id=batch.institution_id,
            file_id=row.id,
            recipient_id=UUID(decision.recipient_id) if decision.recipient_id else None,
            document_type=fields["document_type"],
            evidence_type=fields["evidence_type"],
            department=fields["department"],
            grade_class=fields["grade_class"],
            issue_year=fields["issue_year"],
            match_status=decision.status,
            match_tier=decision.tier,
            match_method=decision.method,
            reason=decision.reason[:200],
            detail=(decision.detail or None),
            candidate_ids=list(decision.candidate_ids),
            warnings=warnings,
            created_at=_now(),
        )
        db.add(item)
        db.flush()
        db.add(
            BatchItemEvent(
                id=uuid.uuid4(),
                batch_id=batch.id,
                item_id=item.id,
                institution_id=batch.institution_id,
                actor_user_id=actor.id,
                event_type="analyzed",
                payload={"status": decision.status, "reason": decision.reason},
                created_at=_now(),
            )
        )
    if not live or needs_attention:
        batch.status = "needs_attention"
    else:
        batch.status = "ready"
    batch.heartbeat_at = _now()
    batch.analysis_error = None
    _touch(batch)
    db.commit()


def _mark_analysis_failed(batch_id: str) -> None:
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        batch = db.get(CertificateBatch, UUID(batch_id))
        if batch is None or batch.status in {"cancelled", "expired"}:
            return
        batch.status = "needs_attention"
        batch.analysis_error = "The certificates could not be read. Try the upload again."
        batch.heartbeat_at = _now()
        _touch(batch)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Could not record a batch analysis failure")
    finally:
        db.close()


def analyze_batch_job(batch_id: str, actor_id: str) -> None:
    """Background analysis. Uses a new session and reloads the user by id."""
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        actor = db.get(User, UUID(actor_id))
        batch = db.get(CertificateBatch, UUID(batch_id))
        if actor is None or batch is None or batch.institution_id != actor.institution_id:
            return
        if batch.status in {"cancelled", "expired"}:
            return
        try:
            _run_analysis(db, batch, actor)
        except _AnalysisStopped:
            db.rollback()
    except Exception:
        logger.exception("Batch analysis failed")
        db.rollback()
        _mark_analysis_failed(batch_id)
    finally:
        db.close()


def recover_interrupted_batches(db: Session) -> int:
    """Leave a batch alone while its heartbeat is fresh. A dead run is interrupted."""
    now = _now()
    cutoff = now - timedelta(seconds=BATCH_HEARTBEAT_STALE_SECONDS)
    rows = db.query(CertificateBatch).filter(CertificateBatch.status == "analyzing").all()
    changed = 0
    for batch in rows:
        if batch.heartbeat_at is not None and batch.heartbeat_at >= cutoff:
            continue
        batch.status = "needs_attention"
        batch.analysis_error = (
            "Reading stopped because the server restarted. Upload the certificates again if the list is incomplete."
        )
        batch.updated_at = now
        batch.version += 1
        changed += 1
    if changed:
        db.commit()
    return changed


def expire_due_batches(db: Session) -> int:
    now = _now()
    rows = (
        db.query(CertificateBatch)
        .filter(
            CertificateBatch.status.in_(["draft", "needs_attention", "ready"]),
            CertificateBatch.expires_at < now,
        )
        .all()
    )
    for batch in rows:
        purge_unregistered_files(db, batch)
        batch.status = "expired"
        batch.updated_at = now
        batch.version += 1
        _audit(db, "batch.expired", batch, None, {})
    if rows:
        db.commit()
    return len(rows)


def maintain_batches_on_startup(db: Session) -> None:
    try:
        if not inspect(db.get_bind()).has_table("certificate_batches"):
            return
        recover_interrupted_batches(db)
        expire_due_batches(db)
    except Exception:
        db.rollback()
        logger.exception("Batch startup maintenance failed")


def _email_counts(recipients: list[BatchRecipient]) -> dict:
    clean = [row for row in recipients if not row.conflict_code]
    with_email = sum(1 for row in clean if row.email)
    without = len(clean) - with_email
    return {"holders_with_email": with_email, "holders_without_email": without}


def match_counts(db: Session, batch_id: UUID) -> dict:
    rows = (
        db.query(BatchItem.match_status, func.count(BatchItem.id))
        .filter(BatchItem.batch_id == batch_id, BatchItem.registered_document_id.is_(None))
        .group_by(BatchItem.match_status)
        .all()
    )
    by_status = {status: count for status, count in rows}
    registered = (
        db.query(func.count(BatchItem.id))
        .filter(BatchItem.batch_id == batch_id, BatchItem.registered_document_id.isnot(None))
        .scalar()
    )

    # Only the people whose document is about to be issued: the list may be the whole student register.
    going_out = (
        db.query(BatchRecipient.id, BatchRecipient.email)
        .join(BatchItem, BatchItem.recipient_id == BatchRecipient.id)
        .filter(
            BatchItem.batch_id == batch_id,
            BatchItem.registered_document_id.is_(None),
            BatchItem.match_status.in_(_MATCHED),
        )
        .distinct()
        .all()
    )
    with_email = sum(1 for _, email in going_out if email)

    def total(*keys: str) -> int:
        return sum(by_status.get(key, 0) for key in keys)

    return {
        "certificates": sum(by_status.values()) + registered,
        "registered": registered,
        "matched": total(*_MATCHED),
        "need_confirming": total(*_NEED_CONFIRMING),
        "need_person": total(*_NEED_PERSON),
        "left_out": total(*_LEFT_OUT),
        "matched_with_email": with_email,
        "matched_without_email": len(going_out) - with_email,
    }


def batch_payload(db: Session, batch: CertificateBatch) -> dict:
    recipients = db.query(BatchRecipient).filter(BatchRecipient.batch_id == batch.id).all()
    counts = _email_counts(recipients)
    conflicts = [
        {"line": row.source_line, "code": row.conflict_code, "message": row.conflict_detail}
        for row in recipients
        if row.conflict_code
    ]
    missing_department = not batch.default_department and any(
        not row.conflict_code and not row.department for row in recipients
    )
    will_email = counts["holders_with_email"] if batch.notify_holders else 0
    return {
        "id": str(batch.id),
        "name": batch.name,
        "status": batch.status,
        "version": batch.version,
        "default_document_type": batch.default_document_type,
        "default_evidence_type": batch.default_evidence_type,
        "default_department": batch.default_department,
        "default_issue_year": batch.default_issue_year,
        "default_grade_class": batch.default_grade_class,
        "notify_holders": batch.notify_holders,
        "holders_with_email": counts["holders_with_email"],
        "holders_without_email": counts["holders_without_email"],
        "will_email": will_email,
        "department_warning": _DEPARTMENT_WARNING if missing_department else None,
        "field_sources": registration_field_sources(),
        "expires_at": batch.expires_at.isoformat() if batch.expires_at else None,
        "analysis_error": batch.analysis_error,
        "upload_notices": batch.upload_notices or [],
        "recipient_count": sum(1 for row in recipients if not row.conflict_code),
        "match_counts": match_counts(db, batch.id),
        "conflict_count": len(conflicts),
        "conflicts": conflicts[:100],
        "created_at": batch.created_at.isoformat() if batch.created_at else None,
    }


def list_batches(db: Session, institution_id: UUID) -> list[dict]:
    rows = (
        db.query(CertificateBatch)
        .filter(CertificateBatch.institution_id == institution_id)
        .order_by(CertificateBatch.created_at.desc())
        .limit(50)
        .all()
    )
    payload = []
    for row in rows:
        counts = match_counts(db, row.id)
        payload.append(
            {
                "id": str(row.id),
                "name": row.name,
                "status": row.status,
                "version": row.version,
                "expires_at": row.expires_at.isoformat() if row.expires_at else None,
                "created_at": row.created_at.isoformat() if row.created_at else None,
                "match_counts": counts,
            }
        )
    return payload


def list_items(
    db: Session,
    batch: CertificateBatch,
    limit: int,
    offset: int,
    *,
    status_filter: str | None = None,
    q: str | None = None,
) -> dict:
    query = db.query(BatchItem).filter(BatchItem.batch_id == batch.id, BatchItem.institution_id == batch.institution_id)
    if status_filter == "needs_attention":
        query = query.filter(BatchItem.match_status.in_(_NEED_CONFIRMING + _NEED_PERSON))
    elif status_filter == "matched":
        query = query.filter(BatchItem.match_status.in_(_MATCHED))
    elif status_filter == "left_out":
        query = query.filter(BatchItem.match_status.in_(_LEFT_OUT))
    term = (q or "").strip()
    if term:
        like = like_contains(term)
        query = query.outerjoin(BatchFile, BatchFile.id == BatchItem.file_id).outerjoin(
            BatchRecipient, BatchRecipient.id == BatchItem.recipient_id
        )
        query = query.filter(
            or_(
                BatchFile.original_filename.ilike(like, escape=LIKE_ESCAPE),
                BatchRecipient.full_name.ilike(like, escape=LIKE_ESCAPE),
                BatchItem.reason.ilike(like, escape=LIKE_ESCAPE),
            )
        )
    total = query.count()
    rows = query.order_by(BatchItem.created_at.asc()).offset(offset).limit(limit).all()
    files = {
        row.id: row
        for row in db.query(BatchFile).filter(BatchFile.batch_id == batch.id)
    }
    recipients = {
        row.id: row
        for row in db.query(BatchRecipient).filter(BatchRecipient.batch_id == batch.id)
    }
    items = []
    for row in rows:
        file_row = files.get(row.file_id)
        recipient = recipients.get(row.recipient_id) if row.recipient_id else None
        items.append(
            {
                "id": str(row.id),
                "file_id": str(row.file_id),
                "filename": file_row.original_filename if file_row else "",
                "text_status": file_row.text_status if file_row else "",
                "recipient_id": str(row.recipient_id) if row.recipient_id else None,
                "recipient_name": recipient.full_name if recipient else None,
                "student_number": recipient.student_number if recipient else None,
                "document_type": row.document_type,
                "department": row.department,
                "grade_class": row.grade_class,
                "issue_year": row.issue_year,
                "evidence_type": row.evidence_type,
                "match_status": row.match_status,
                "match_tier": row.match_tier,
                "match_method": row.match_method,
                "reason": row.reason,
                "detail": row.detail,
                "candidates": _candidate_names(recipients, row.candidate_ids or []),
                "warnings": row.warnings or [],
                "registered": row.registered_document_id is not None,
                "already_registered": bool(file_row.already_registered) if file_row else False,
            }
        )
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "counts": match_counts(db, batch.id),
        "items": items,
    }


def _candidate_names(recipients: dict, candidate_ids: list) -> list[dict]:
    payload = []
    for raw in candidate_ids:
        row = recipients.get(UUID(str(raw))) if raw else None
        if row is None:
            continue
        payload.append({"id": str(row.id), "full_name": row.full_name, "student_number": row.student_number})
    return payload


def read_batch_file(db: Session, batch: CertificateBatch, file_id: UUID) -> tuple[str, bytes]:
    row = (
        db.query(BatchFile)
        .filter(BatchFile.id == file_id, BatchFile.batch_id == batch.id, BatchFile.institution_id == batch.institution_id)
        .first()
    )
    if row is None or not row.storage_key:
        raise HTTPException(status_code=404, detail="File not found.")
    try:
        data = storage().read(row.storage_key)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="File not found.") from exc
    return row.original_filename, data


def _recipient_from_register(db: Session, batch: CertificateBatch, student_id: UUID) -> UUID:
    """The batch's entry for this person, added from the register when the list does not have them yet."""
    student = db.query(Student).filter(Student.id == student_id, Student.institution_id == batch.institution_id).first()
    if student is None:
        raise HTTPException(status_code=404, detail="This person is not on your student register.")
    listed = (
        db.query(BatchRecipient)
        .filter(
            BatchRecipient.batch_id == batch.id,
            BatchRecipient.conflict_code.is_(None),
            or_(BatchRecipient.recognized_student_id == student.id, BatchRecipient.student_number == student.student_number),
        )
        .first()
    )
    if listed is not None:
        listed.email = listed.email or student.email  # an email may have been added since the list was made
        return listed.id
    row = BatchRecipient(
        id=uuid.uuid4(),
        batch_id=batch.id,
        institution_id=batch.institution_id,
        full_name=student.full_name[:200],
        normalized_name=" ".join(name_tokens(student.full_name))[:200],
        student_number=student.student_number,
        email=student.email,
        programme=student.program,
        department=student.department,
        source="register",
        recognized_student_id=student.id,
        created_at=_now(),
    )
    db.add(row)
    db.flush()
    return row.id


def update_batch_item(
    db: Session,
    batch: CertificateBatch,
    item_id: UUID,
    actor: User,
    changes: dict,
) -> dict:
    _require_editable(batch)
    item = (
        db.query(BatchItem)
        .filter(
            BatchItem.id == item_id,
            BatchItem.batch_id == batch.id,
            BatchItem.institution_id == batch.institution_id,
        )
        .first()
    )
    if item is None:
        raise HTTPException(status_code=404, detail="Batch item not found.")
    if item.registered_document_id is not None:
        raise HTTPException(status_code=400, detail="This document is already registered.")

    if changes.get("student_id"):
        changes = {**changes, "recipient_id": _recipient_from_register(db, batch, changes["student_id"])}

    old_recipient_id = item.recipient_id
    new_recipient_id = item.recipient_id
    new_doc_type = item.document_type

    if "recipient_id" in changes:
        raw_recip = changes["recipient_id"]
        if raw_recip is None or str(raw_recip).strip() == "":
            new_recipient_id = None
        else:
            try:
                recip_uuid = UUID(str(raw_recip))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Invalid recipient ID.") from exc
            recip = (
                db.query(BatchRecipient)
                .filter(
                    BatchRecipient.id == recip_uuid,
                    BatchRecipient.batch_id == batch.id,
                )
                .first()
            )
            if recip is None:
                raise HTTPException(status_code=400, detail="Recipient not found in this batch.")
            new_recipient_id = recip_uuid

    if "document_type" in changes and changes["document_type"]:
        new_doc_type = check_document_type(changes["document_type"])

    if new_recipient_id is not None:
        conflict = (
            db.query(BatchItem)
            .filter(
                BatchItem.batch_id == batch.id,
                BatchItem.recipient_id == new_recipient_id,
                BatchItem.document_type == new_doc_type,
                BatchItem.id != item.id,
            )
            .first()
        )
        if conflict:
            raise HTTPException(
                status_code=400,
                detail="This recipient is already assigned to another document of the same type in this batch.",
            )

    item.recipient_id = new_recipient_id
    item.document_type = new_doc_type

    if "department" in changes and changes["department"] is not None:
        item.department = str(changes["department"]).strip()[:120]
    if "grade_class" in changes:
        raw_grade = changes["grade_class"]
        item.grade_class = str(raw_grade).strip()[:80] if raw_grade else None
    if "issue_year" in changes and changes["issue_year"] is not None:
        item.issue_year = check_issue_year(int(changes["issue_year"]))
    if "evidence_type" in changes and changes["evidence_type"]:
        item.evidence_type = check_evidence(changes["evidence_type"])

    if "match_status" in changes and changes["match_status"]:
        status = str(changes["match_status"]).strip().lower()
        if status not in {"confirmed", "excluded", "unresolved", "needs_confirmation", "auto_confirmed"}:
            raise HTTPException(status_code=400, detail="Invalid match status.")
        if status in {"confirmed", "auto_confirmed"} and not item.recipient_id:
            raise HTTPException(status_code=400, detail="Cannot confirm a document without an assigned recipient.")
        item.match_status = status
        if status == "confirmed":
            item.reason = "Confirmed by user"
        elif status == "excluded":
            item.reason = "Left out by user"
            item.recipient_id = None
    elif "recipient_id" in changes and new_recipient_id is not None:
        item.match_status = "confirmed"
        item.reason = "Manually matched"

    _touch(batch)
    db.add(
        BatchItemEvent(
            id=uuid.uuid4(),
            batch_id=batch.id,
            item_id=item.id,
            institution_id=batch.institution_id,
            actor_user_id=actor.id,
            event_type="item_updated",
            payload={
                "old_recipient_id": str(old_recipient_id) if old_recipient_id else None,
                "new_recipient_id": str(new_recipient_id) if new_recipient_id else None,
                "status": item.match_status,
                "document_type": item.document_type,
            },
            created_at=_now(),
        )
    )
    db.commit()
    db.refresh(item)
    recipient = db.get(BatchRecipient, item.recipient_id) if item.recipient_id else None
    return {
        "item": {
            "id": str(item.id),
            "file_id": str(item.file_id),
            "recipient_id": str(item.recipient_id) if item.recipient_id else None,
            "recipient_name": recipient.full_name if recipient else None,
            "student_number": recipient.student_number if recipient else None,
            "document_type": item.document_type,
            "department": item.department,
            "grade_class": item.grade_class,
            "issue_year": item.issue_year,
            "evidence_type": item.evidence_type,
            "match_status": item.match_status,
            "reason": item.reason,
        },
        "counts": match_counts(db, batch.id),
    }


def register_batch(
    db: Session,
    batch: CertificateBatch,
    actor: User,
    *,
    terms_agreed: bool = False,
    qr_position: str = "bottom_right",
    create_pins: bool = False,
) -> dict:
    if not terms_agreed:
        raise HTTPException(
            status_code=400,
            detail="You must confirm that these document records are authorized for issuance before registering.",
        )
    if batch.status == "registering":
        raise HTTPException(status_code=409, detail="This batch is already being registered. Wait for it to finish.")
    if batch.status in {"cancelled", "expired", "completed"}:
        raise HTTPException(status_code=400, detail=f"Cannot register a batch with status '{batch.status}'.")
    # Take the row lock and look again: two clicks at the same moment must not both start the registration.
    db.refresh(batch, with_for_update=True)
    if batch.status == "registering":
        raise HTTPException(status_code=409, detail="This batch is already being registered. Wait for it to finish.")

    assert_batch_allowed(db, actor.institution_id)

    confirmed_items = (
        db.query(BatchItem)
        .filter(
            BatchItem.batch_id == batch.id,
            BatchItem.institution_id == batch.institution_id,
            BatchItem.match_status.in_(["auto_confirmed", "confirmed"]),
            BatchItem.recipient_id.isnot(None),
            BatchItem.registered_document_id.is_(None),  # a second try is only for what failed the first time
        )
        .all()
    )
    if not confirmed_items:
        raise HTTPException(
            status_code=400,
            detail="No confirmed documents to register. Review and confirm matches first.",
        )

    if actor.role == UserRole.institution_admin and actor.institution is not None:
        check_batch_fits(actor.institution, len(confirmed_items))
        assert_batch_fits_plan(db, actor.institution_id, len(confirmed_items))

    file_ids = [item.file_id for item in confirmed_items]
    recipient_ids = [item.recipient_id for item in confirmed_items]
    files = {
        row.id: row
        for row in db.query(BatchFile).filter(BatchFile.id.in_(file_ids)).all()
    }
    recipients = {
        row.id: row
        for row in db.query(BatchRecipient).filter(BatchRecipient.id.in_(recipient_ids)).all()
    }

    backend = storage()
    pdfs: dict[str, bytes] = {}
    for f in files.values():
        if f.storage_key:
            try:
                data = backend.read(f.storage_key)
                pdfs[str(f.id)] = data  # by file, never by name: two files may have the same name
            except Exception as exc:
                logger.error("Could not read batch file %s: %s", f.storage_key, exc)

    parsed_rows: list[dict] = []
    failed: list[dict] = []
    item_by_row: dict[int, BatchItem] = {}

    for idx, item in enumerate(confirmed_items, start=1):
        f = files.get(item.file_id)
        r = recipients.get(item.recipient_id)
        if not f or not r:
            failed.append({"row": idx, "error": "Missing file or recipient record."})
            continue
        key = str(f.id)
        if key not in pdfs:
            failed.append({"row": idx, "error": f"PDF content missing for {f.original_filename}."})
            continue
        dept = (item.department or r.department or batch.default_department or "General").strip() or "General"
        item_by_row[idx] = item
        parsed_rows.append({
            "row": idx,
            "holder_name": r.full_name,
            "document_type": item.document_type,
            "department": dept[:120],
            "issue_year": item.issue_year,
            "grade_class": item.grade_class or r.grade_class,
            "custom_document_id": None,
            "evidence_type": item.evidence_type or batch.default_evidence_type,
            "holder_email": r.email,
            "student_number": r.student_number,
            "qr_position": qr_position,
            "pdf_filename": f.original_filename,
            "pdf_key": key,
            "create_pin": create_pins,
        })

    if not parsed_rows:
        return bulk_result(len(failed), [], failed)

    batch.status = "registering"
    _touch(batch)
    db.commit()

    try:
        result = register_bulk_documents(
            db=db,
            actor=actor,
            parsed_rows=parsed_rows,
            failed=failed,
            pdfs=pdfs,
            dry_run=False,
            create_missing_students=True,
            notify_holders=batch.notify_holders,
        )
    except Exception as exc:
        batch.status = "needs_attention"
        batch.analysis_error = f"Registration failed: {str(exc)}"
        _touch(batch)
        db.commit()
        raise

    for reg in result.get("registered", []):
        row_num = reg.get("row")
        item = item_by_row.get(row_num)
        if item and reg.get("id"):
            try:
                item.registered_document_id = UUID(reg["id"])
                item.registration_status = "registered"
            except (ValueError, TypeError):
                pass

    for fl in result.get("failed", []):
        row_num = fl.get("row")
        item = item_by_row.get(row_num)
        if item:
            # Back under "needs attention" with the reason, so it can be put right and registered from here.
            item.registration_status = "failed"
            item.match_status = "needs_confirmation"
            item.reason = str(fl.get("error") or "This document could not be registered.")[:200]

    if result.get("failed_count", 0) > 0:
        batch.status = "needs_attention"  # its files are kept until it is finished, cancelled or expires
    else:
        batch.status = "completed"
        purge_unregistered_files(db, batch)
    _touch(batch)
    _audit(
        db,
        "batch.registered",
        batch,
        actor,
        {
            "registered_count": result.get("registered_count", 0),
            "failed_count": result.get("failed_count", 0),
        },
    )
    db.commit()
    db.refresh(batch)
    return result
