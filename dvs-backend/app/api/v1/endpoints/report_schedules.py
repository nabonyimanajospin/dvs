"""Scheduled reports: the institution administrator chooses who gets the figures, and how often."""
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import require_compliant_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.enums import UserRole
from app.models.report_schedule import ReportSchedule
from app.models.user import User
from app.services import report_schedule_service as schedules
from app.services.audit import write_audit_log

router = APIRouter()

Admin = Depends(require_compliant_roles(UserRole.institution_admin))


class ScheduleIn(BaseModel):
    frequency: str = Field(min_length=1, max_length=10)
    recipients: list[str] = Field(default_factory=list, max_length=50)


class SchedulePatch(BaseModel):
    frequency: str | None = Field(default=None, max_length=10)
    recipients: list[str] | None = Field(default=None, max_length=50)
    active: bool | None = None


def _out(row: ReportSchedule) -> dict:
    return {
        "id": str(row.id),
        "frequency": row.frequency,
        "recipients": list(row.recipients or []),
        "active": row.active,
        "next_run_at": row.next_run_at.isoformat() if row.next_run_at else None,
        "last_run_at": row.last_run_at.isoformat() if row.last_run_at else None,
        "last_result": row.last_result,
    }


def _own(db: Session, actor: User, schedule_id: UUID) -> ReportSchedule:
    row = db.query(ReportSchedule).filter(ReportSchedule.id == schedule_id, ReportSchedule.institution_id == actor.institution_id).first()
    if row is None:
        raise HTTPException(status_code=404, detail="That scheduled report was not found.")
    return row


def _log(db: Session, actor: User, action: str, row: ReportSchedule, **details) -> None:
    write_audit_log(
        db, action=action, target_type="report_schedule", target_id=str(row.id),
        actor_user_id=actor.id, actor_role=actor.role.value, metadata={"institution_id": str(actor.institution_id), **details},
    )


def _refuse(error: schedules.ScheduleError):
    return HTTPException(status_code=400, detail=str(error))


@router.get("")
def list_schedules(request: Request, db: Session = Depends(get_db), actor: User = Admin):
    rows = db.query(ReportSchedule).filter(ReportSchedule.institution_id == actor.institution_id).order_by(ReportSchedule.created_at).all()
    return success_response(
        data={"schedules": [_out(row) for row in rows], "limits": {"schedules": schedules.MAX_SCHEDULES_PER_INSTITUTION, "recipients": schedules.MAX_RECIPIENTS}},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("")
def create_schedule(payload: ScheduleIn, request: Request, db: Session = Depends(get_db), actor: User = Admin):
    try:
        row = schedules.create_schedule(db, actor.institution_id, actor.id, payload.frequency, payload.recipients)
    except schedules.ScheduleError as error:
        raise _refuse(error) from None
    _log(db, actor, "report_schedule.created", row, frequency=row.frequency, recipients=len(row.recipients))
    db.commit()
    return success_response(data=_out(row), request_id=getattr(request.state, "request_id", None))


@router.patch("/{schedule_id}")
def update_schedule(schedule_id: UUID, payload: SchedulePatch, request: Request, db: Session = Depends(get_db), actor: User = Admin):
    row = _own(db, actor, schedule_id)
    try:
        schedules.update_schedule(row, frequency=payload.frequency, recipients=payload.recipients, active=payload.active)
    except schedules.ScheduleError as error:
        raise _refuse(error) from None
    _log(db, actor, "report_schedule.updated", row, frequency=row.frequency, recipients=len(row.recipients), active=row.active)
    db.commit()
    return success_response(data=_out(row), request_id=getattr(request.state, "request_id", None))


@router.delete("/{schedule_id}")
def delete_schedule(schedule_id: UUID, request: Request, db: Session = Depends(get_db), actor: User = Admin):
    row = _own(db, actor, schedule_id)
    _log(db, actor, "report_schedule.deleted", row)
    db.delete(row)
    db.commit()
    return success_response(data={"status": "deleted"}, request_id=getattr(request.state, "request_id", None))


@router.post("/{schedule_id}/send-now")
def send_schedule_now(schedule_id: UUID, request: Request, db: Session = Depends(get_db), actor: User = Admin):
    row = _own(db, actor, schedule_id)
    try:
        count = schedules.send_now(db, row)
    except schedules.ScheduleError as error:
        raise HTTPException(status_code=429, detail=str(error)) from None
    _log(db, actor, "report_schedule.sent_now", row, recipients=count)
    db.commit()
    return success_response(data={"queued": count, "schedule": _out(row)}, request_id=getattr(request.state, "request_id", None))
