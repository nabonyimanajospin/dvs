"""Reports emailed on a schedule: who gets what, when it is due, and the email itself.

The email carries totals only (no holder names, no document IDs), so it is safe to send to a board member or a
regulator's address. The full report, as PDF or Excel, stays behind the sign-in.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from html import escape
from uuid import UUID

from email_validator import EmailNotValidError, validate_email
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.report_schedule import ReportSchedule
from app.services.outbox_service import queue_transactional_email
from app.services.report_service import compute_report_summary
from app.services.tabular_export import OUTCOME_LABELS

FREQUENCIES = ("weekly", "monthly")
MAX_SCHEDULES_PER_INSTITUTION = 5
MAX_RECIPIENTS = 10
RUN_HOUR_UTC = 4  # 06:00 in Kigali


class ScheduleError(ValueError):
    """The request cannot be accepted; the message is meant to be shown to the person."""


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def next_run_after(frequency: str, after: datetime) -> datetime:
    """Weekly runs on Monday, monthly on the 1st, both at 04:00 UTC, always strictly after `after`."""
    day = after.replace(hour=RUN_HOUR_UTC, minute=0, second=0, microsecond=0)
    if frequency == "weekly":
        day += timedelta(days=(7 - day.weekday()) % 7)
        if day <= after:
            day += timedelta(days=7)
        return day
    first = day.replace(day=1)
    if first <= after:
        first = (first.replace(day=28) + timedelta(days=4)).replace(day=1)
    return first


def period_for(frequency: str, run_at: datetime) -> tuple[datetime, datetime]:
    """What a run on `run_at` reports on: the last full week, or the last full calendar month."""
    today = datetime.combine(run_at.date(), datetime.min.time())
    if frequency == "weekly":
        return today - timedelta(days=7), today
    this_month = today.replace(day=1)
    previous_month = (this_month - timedelta(days=1)).replace(day=1)
    return previous_month, this_month


def clean_recipients(raw: list[str]) -> list[str]:
    seen: dict[str, None] = {}
    for item in raw or []:
        address = (item or "").strip().lower()
        if not address:
            continue
        try:
            address = validate_email(address, check_deliverability=False).normalized.lower()
        except EmailNotValidError:
            raise ScheduleError(f"'{item.strip()[:60]}' is not a valid email address.") from None
        seen[address] = None
    recipients = list(seen)
    if not recipients:
        raise ScheduleError("Add at least one email address.")
    if len(recipients) > MAX_RECIPIENTS:
        raise ScheduleError(f"A schedule can have at most {MAX_RECIPIENTS} recipients.")
    return recipients


def create_schedule(db: Session, institution_id: UUID, created_by: UUID, frequency: str, recipients: list[str]) -> ReportSchedule:
    if frequency not in FREQUENCIES:
        raise ScheduleError("Choose weekly or monthly.")
    cleaned = clean_recipients(recipients)
    existing = db.query(ReportSchedule).filter(ReportSchedule.institution_id == institution_id).count()
    if existing >= MAX_SCHEDULES_PER_INSTITUTION:
        raise ScheduleError(f"You can have at most {MAX_SCHEDULES_PER_INSTITUTION} scheduled reports. Remove one first.")
    schedule = ReportSchedule(
        institution_id=institution_id, created_by=created_by, frequency=frequency,
        recipients=cleaned, active=True, next_run_at=next_run_after(frequency, _now()),
    )
    db.add(schedule)
    db.flush()
    return schedule


def update_schedule(schedule: ReportSchedule, *, frequency: str | None, recipients: list[str] | None, active: bool | None) -> None:
    if frequency is not None:
        if frequency not in FREQUENCIES:
            raise ScheduleError("Choose weekly or monthly.")
        if frequency != schedule.frequency:
            schedule.frequency = frequency
            schedule.next_run_at = next_run_after(frequency, _now())
    if recipients is not None:
        schedule.recipients = clean_recipients(recipients)
    if active is not None:
        schedule.active = active
        if active:
            schedule.next_run_at = next_run_after(schedule.frequency, _now())


def _site_url() -> str:
    return settings.VERIFY_BASE_URL.rsplit("/verify", 1)[0].rstrip("/")


def build_report_email(institution_name: str, summary: dict, frequency: str) -> tuple[str, str]:
    issued, checks = summary["issued"], summary["verifications"]
    period = f"{summary['period']['from']} to {summary['period']['to']}"
    kind = "Weekly" if frequency == "weekly" else "Monthly"
    subject = f"{kind} DDVS report for {institution_name}: {period}"

    def rows(pairs: list[tuple[str, int]]) -> str:
        return "".join(
            f'<tr><td style="padding:4px 12px 4px 0;color:#334155">{escape(str(label))}</td>'
            f'<td style="padding:4px 0;text-align:right;font-weight:600">{count}</td></tr>'
            for label, count in pairs
        )

    outcomes = [(OUTCOME_LABELS.get(key, key), count) for key, count in sorted(checks["by_outcome"].items(), key=lambda i: -i[1])]
    altered = checks["warnings"].get("TAMPERED", 0)
    warning = (
        f'<p style="padding:10px 12px;background:#fff1f2;border:1px solid #fecdd3;border-radius:6px;color:#881337">'
        f"<strong>{altered}</strong> check{'s' if altered != 1 else ''} found an altered file this period. "
        f"Sign in to see which documents.</p>"
        if altered
        else ""
    )
    body = f"""
    <div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;color:#0f172a;max-width:560px">
      <p>{kind} report for <strong>{escape(institution_name)}</strong><br><span style="color:#64748b">{escape(period)}</span></p>
      <table style="border-collapse:collapse;width:100%;margin:8px 0">
        {rows([("Documents issued", issued["total"]), ("Waiting for approval", issued.get("waiting_approval", 0)), ("Checks of your documents", checks["total"])])}
      </table>
      {warning}
      <p style="margin-top:16px"><strong>Checks by result</strong></p>
      <table style="border-collapse:collapse;width:100%">{rows(outcomes) if outcomes else '<tr><td style="color:#64748b">No checks in this period.</td></tr>'}</table>
      <p style="margin-top:20px">The full report, as PDF or Excel, is in <a href="{escape(_site_url())}/dashboard/reports">Reports</a> after you sign in.</p>
      <p style="color:#64748b;font-size:13px">You receive this because {escape(institution_name)} added your address to its scheduled reports on DDVS.
      Ask the institution's administrator to remove you. These figures are totals only; no names or document numbers are included.</p>
    </div>
    """
    return subject, body


def _queue_report(db: Session, schedule: ReportSchedule, institution: Institution, start: datetime, end: datetime) -> int:
    summary = compute_report_summary(db, schedule.institution_id, start, end)
    subject, body = build_report_email(institution.name, summary, schedule.frequency)
    for address in schedule.recipients:
        queue_transactional_email(db, address, subject, body, metadata={"kind": "scheduled_report", "schedule_id": str(schedule.id)})
    return len(schedule.recipients)


SEND_NOW_COOLDOWN = timedelta(minutes=10)


def send_now(db: Session, schedule: ReportSchedule) -> int:
    """Send the latest finished period to the recipients straight away, without moving the schedule."""
    if schedule.last_run_at and _now() - schedule.last_run_at < SEND_NOW_COOLDOWN:
        raise ScheduleError("This report was sent a moment ago. Please wait a few minutes before sending it again.")
    institution = db.query(Institution).filter(Institution.id == schedule.institution_id).one()
    start, end = period_for(schedule.frequency, _now())
    count = _queue_report(db, schedule, institution, start, end)
    schedule.last_run_at = _now()
    schedule.last_result = f"Sent to {count} recipient{'s' if count != 1 else ''} (on request)"
    return count


def run_due_schedules(db: Session, now: datetime | None = None) -> int:
    """Send every schedule that is due, then move it to its next date. Returns how many were sent."""
    moment = now or _now()
    due = (
        db.query(ReportSchedule)
        .filter(ReportSchedule.active.is_(True), ReportSchedule.next_run_at <= moment)
        .order_by(ReportSchedule.next_run_at)
        .with_for_update(skip_locked=True)
        .limit(200)
        .all()
    )
    sent = 0
    for schedule in due:
        institution = db.query(Institution).filter(Institution.id == schedule.institution_id).first()
        schedule.last_run_at = moment
        schedule.next_run_at = next_run_after(schedule.frequency, moment)
        if institution is None or institution.status != InstitutionStatus.approved:
            schedule.last_result = "Skipped: the institution is not active"
            continue
        start, end = period_for(schedule.frequency, moment)
        count = _queue_report(db, schedule, institution, start, end)
        schedule.last_result = f"Sent to {count} recipient{'s' if count != 1 else ''}"
        sent += 1
    db.commit()
    return sent
