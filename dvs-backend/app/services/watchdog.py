"""The watchdog: notices when something the system depends on stops working, and tells a person.

It runs every few minutes inside the application (see scheduler.py). Each run:
  1. looks for problems (a dependency down, no recent backup, emails not leaving, disk nearly full),
  2. compares them with what it already knew, so a problem is announced once when it appears, reminded about while
     it lasts (every 6 hours if critical, daily otherwise), and announced again when it is fixed,
  3. sends the alert by email (through the outbox, so it is retried) and, if configured, to a webhook.

What it cannot do is tell you the whole application is down, because it lives inside it. Point an external uptime
monitor at /health/ready for that (docs/MONITORING.md).
"""
from __future__ import annotations

import logging
import shutil
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from html import escape

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.outbox import EmailOutbox
from app.services import system_settings as store

logger = logging.getLogger(__name__)

CRITICAL, WARNING = "critical", "warning"
REMIND_AFTER = {CRITICAL: timedelta(hours=6), WARNING: timedelta(hours=24)}
OUTBOX_STUCK_AFTER = timedelta(minutes=20)
OUTBOX_FAILED_LIMIT = 5
NEVER_BACKED_UP_GRACE = timedelta(hours=48)
DISK_WARNING_FREE, DISK_CRITICAL_FREE = 0.10, 0.05


@dataclass(frozen=True)
class Problem:
    code: str  # stable key, so the same problem is recognised from run to run
    severity: str
    title: str  # one plain sentence
    action: str  # what to do first


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _disk_free_ratio() -> float | None:
    try:
        usage = shutil.disk_usage(settings.UPLOAD_DIR)
        return usage.free / usage.total if usage.total else None
    except OSError:
        return None


def find_problems(
    db: Session,
    *,
    now: datetime | None = None,
    checks: dict[str, str] | None = None,
    production: bool | None = None,
    disk_free_ratio: float | None = -1.0,
) -> list[Problem]:
    moment = now or _now()
    if production is None:
        production = settings.ENV == "production"
    if checks is None:
        from app.services.readiness import collect_checks

        checks = collect_checks()
    problems: list[Problem] = []

    if checks.get("database") == "error":
        problems.append(Problem("database", CRITICAL, "The database is not answering.", "Check the postgres container and its disk: docker compose ps, then docker compose logs postgres."))
    if checks.get("storage") == "error":
        problems.append(Problem("storage", CRITICAL, "The file storage folder is missing.", "Check that the storage volume is mounted and writable."))
    if checks.get("object_store") == "error":
        problems.append(Problem("object_store", CRITICAL, "The document storage (S3 bucket) is not working. People cannot issue or open documents.", "Check the bucket keys, the bucket name and the provider's status page."))
    if checks.get("redis") == "error":
        problems.append(Problem("redis", CRITICAL if production else WARNING, "Redis is not answering. Sign-in limits and one-time codes are affected.", "Check the redis container: docker compose logs redis."))

    if production:
        backup = store.get_setting(db, store.BACKUP)
        last = _parse(backup.get("last_success_at"))
        first_seen = _parse(store.get_setting(db, store.WATCHDOG).get("first_run"))
        if last is None:
            if first_seen and moment - first_seen > NEVER_BACKED_UP_GRACE:
                problems.append(Problem("backup_missing", CRITICAL, "No backup has ever been reported.", "Run infra/backup/backup.sh by hand and read its output, then check the nightly cron job."))
        elif moment - last > timedelta(hours=settings.BACKUP_MAX_AGE_HOURS):
            hours = int((moment - last).total_seconds() // 3600)
            problems.append(Problem("backup_stale", CRITICAL, f"The last good backup is {hours} hours old.", "Run infra/backup/backup.sh by hand, read why it failed, and check the cron job and the off-site bucket."))

    stuck = db.query(EmailOutbox).filter(EmailOutbox.status == "pending", EmailOutbox.created_at < moment - OUTBOX_STUCK_AFTER).count()
    if stuck:
        problems.append(Problem("email_stuck", WARNING, f"{stuck} email(s) have been waiting more than 20 minutes to be sent.", "Check the mail settings (SMTP host, user and password) and the provider's status."))
    failed = db.query(EmailOutbox).filter(EmailOutbox.status == "failed", EmailOutbox.created_at > moment - timedelta(hours=1)).count()
    if failed >= OUTBOX_FAILED_LIMIT:
        problems.append(Problem("email_failing", WARNING, f"{failed} emails failed to send in the last hour.", "Open the failed rows in email_outbox and read error_message."))

    free = _disk_free_ratio() if disk_free_ratio == -1.0 else disk_free_ratio
    if free is not None and free < DISK_WARNING_FREE:
        level = CRITICAL if free < DISK_CRITICAL_FREE else WARNING
        problems.append(Problem("disk_low", level, f"The server disk is {round((1 - free) * 100)}% full.", "Free space: old backups in /var/backups/dvs, docker system prune (images only), log files."))
    return problems


def _parse(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value).replace(tzinfo=None)
    except ValueError:
        return None


def alert_recipients() -> list[str]:
    raw = settings.ALERT_EMAIL or settings.SUPER_ADMIN_EMAIL
    return [item.strip() for item in raw.split(",") if item.strip()]


def _compose(new: list[Problem], reminders: list[Problem], recovered: list[str]) -> tuple[str, str, str]:
    """(subject, html, plain text)"""
    def block(label: str, items: list[Problem]) -> tuple[str, str]:
        html = f"<p><strong>{escape(label)}</strong></p><ul>" + "".join(
            f"<li><strong>{escape(p.title)}</strong><br>{escape(p.action)}</li>" for p in items
        ) + "</ul>"
        text = label + "\n" + "\n".join(f"- {p.title}\n  {p.action}" for p in items) + "\n"
        return html, text

    html_parts, text_parts = [], []
    if new:
        h, t = block("NEW PROBLEM" + ("S" if len(new) > 1 else ""), new)
        html_parts.append(h), text_parts.append(t)
    if reminders:
        h, t = block("STILL NOT FIXED", reminders)
        html_parts.append(h), text_parts.append(t)
    if recovered:
        html_parts.append("<p><strong>FIXED</strong></p><ul>" + "".join(f"<li>{escape(title)}</li>" for title in recovered) + "</ul>")
        text_parts.append("FIXED\n" + "\n".join(f"- {title}" for title in recovered) + "\n")
    if new or reminders:
        head = (new or reminders)[0]
        extra = len(new) + len(reminders) - 1
        subject = f"[DDVS] ALERT: {head.title}" + (f" (+{extra} more)" if extra else "")
    else:
        subject = f"[DDVS] Fixed: {recovered[0]}" + (f" (+{len(recovered) - 1} more)" if len(recovered) > 1 else "")
    footer = f"Environment: {settings.ENV}. Open the admin console, System, to see the live status."
    return subject, "".join(html_parts) + f"<p style='color:#64748b'>{escape(footer)}</p>", "\n".join(text_parts) + "\n" + footer


def _post_webhook(subject: str, text: str) -> bool:
    url = settings.ALERT_WEBHOOK_URL
    if not url:
        return False
    try:
        import httpx

        if "ntfy" in url:
            response = httpx.post(url, content=text.encode("utf-8"), headers={"Title": subject, "Priority": "high"}, timeout=5)
        else:  # Slack reads "text", Discord reads "content"
            response = httpx.post(url, json={"text": f"{subject}\n{text}", "content": f"**{subject}**\n{text}"[:1900]}, timeout=5)
        response.raise_for_status()
        return True
    except Exception:
        logger.exception("The alert webhook did not accept the message")
        return False


def _announce(db: Session, new: list[Problem], reminders: list[Problem], recovered: list[str]) -> None:
    from app.services.outbox_service import queue_transactional_email

    subject, html, text = _compose(new, reminders, recovered)
    for address in alert_recipients():
        queue_transactional_email(db, address, subject, html, {"kind": "watchdog_alert"})
    _post_webhook(subject, text)
    logger.warning("Watchdog alert sent: %s", subject)


def reconcile(db: Session, problems: list[Problem], now: datetime | None = None, announce: bool = True) -> dict:
    """Compare today's problems with what was already known, alert on the differences, and remember the result."""
    moment = now or _now()
    state = store.get_setting(db, store.WATCHDOG)
    known: dict = dict(state.get("open", {}))
    current = {p.code: p for p in problems}

    new = [p for code, p in current.items() if code not in known]
    reminders = [
        p for code, p in current.items()
        if code in known and (_parse(known[code].get("last_alert")) or moment) + REMIND_AFTER[p.severity] <= moment
    ]
    recovered = [known[code]["title"] for code in known if code not in current]

    if announce and (new or reminders or recovered):
        _announce(db, new, reminders, recovered)

    updated: dict = {}
    for code, p in current.items():
        previous = known.get(code, {})
        alerted_now = p in new or p in reminders
        updated[code] = {
            "severity": p.severity, "title": p.title, "action": p.action,
            "first_seen": previous.get("first_seen") or moment.isoformat(),
            "last_alert": moment.isoformat() if alerted_now else previous.get("last_alert", moment.isoformat()),
        }
    store.set_setting(db, store.WATCHDOG, {
        "open": updated, "last_run_at": moment.isoformat(), "first_run": state.get("first_run") or moment.isoformat(),
    })
    return {"new": len(new), "reminded": len(reminders), "recovered": len(recovered), "open": len(updated)}


def run_watchdog(db: Session, now: datetime | None = None) -> dict:
    """One full pass: look, compare, alert, remember. Returns a small summary."""
    problems = find_problems(db, now=now)
    summary = reconcile(db, problems, now=now)
    db.commit()
    return summary


def current_status(db: Session) -> dict:
    """What the System screen shows: the open problems and when the watchdog last looked."""
    state = store.get_setting(db, store.WATCHDOG)
    open_problems = [{"code": code, **info} for code, info in (state.get("open") or {}).items()]
    open_problems.sort(key=lambda item: (item["severity"] != CRITICAL, item["first_seen"]))
    return {"last_run_at": state.get("last_run_at"), "problems": open_problems}
