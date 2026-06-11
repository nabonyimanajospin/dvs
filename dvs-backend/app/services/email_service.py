"""
Email notification service.
Sends emails on institution approval and suspension.
If SMTP is not configured, logs the email instead of failing.
"""
import logging
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

from app.core.config import settings

logger = logging.getLogger(__name__)


def _smtp_configured() -> bool:
    return bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)


def _send_email(to: str, subject: str, body: str) -> None:
    if not _smtp_configured():
        logger.warning(f"[EMAIL - not configured] SMTP not configured; would send to: {to} | Subject: {subject}")
        return

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = settings.SMTP_FROM
    msg["To"] = to
    msg.attach(MIMEText(body, "html"))

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.SMTP_FROM, to, msg.as_string())
        logger.info(f"Email sent to {to}: {subject}")
    except Exception as e:
        logger.error(f"Failed to send email to {to}: {e}")
        raise


def send_institution_approved(institution_name: str, to_email: str) -> None:
    subject = "Your institution has been approved on DDVS"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>Your institution has been <strong>approved</strong> on the Digital Document Verification System (DDVS).</p>
    <p>You can now log in and start registering documents for verification.</p>
    <p>If you have any questions, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def send_institution_suspended(institution_name: str, to_email: str) -> None:
    subject = "Your institution account has been suspended on DDVS"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>Your institution account on the Digital Document Verification System (DDVS) has been <strong>suspended</strong>.</p>
    <p>Your users will not be able to log in or register documents until the suspension is lifted.</p>
    <p>To appeal or get more information, please contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def send_institution_reactivated(institution_name: str, to_email: str) -> None:
    subject = "Your institution account has been reactivated on DDVS"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>Your institution account on the Digital Document Verification System (DDVS) has been <strong>reactivated</strong>.</p>
    <p>You can now log in and continue registering documents.</p>
    <p>If you have any questions, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def send_admin_security_alert(subject: str, body: str) -> None:
    _send_email(settings.SUPER_ADMIN_EMAIL, subject, body)


def send_document_verification_notice(
    institution_name: str,
    to_email: str,
    public_document_id: str,
    verifier_ip: str,
    checked_at: str,
    outcome: str,
) -> None:
    subject = f"DDVS document verification notice: {public_document_id}"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>A document issued by your institution was checked on the Digital Document Verification System (DDVS).</p>
    <ul>
      <li><strong>Document ID:</strong> {public_document_id}</li>
      <li><strong>Outcome:</strong> {outcome}</li>
      <li><strong>Verifier IP:</strong> {verifier_ip}</li>
      <li><strong>Timestamp:</strong> {checked_at}</li>
    </ul>
    <p>If this activity looks unusual, review the document and audit logs in your DDVS dashboard.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)
