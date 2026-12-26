import logging
import re
import smtplib
import time
from concurrent.futures import ThreadPoolExecutor
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from html import escape, unescape

from app.core.config import settings

logger = logging.getLogger(__name__)

# Bounded background worker pool for email dispatch (prevents unbound thread exhaustion)
_email_executor = ThreadPoolExecutor(max_workers=5, thread_name_prefix="email-sender")

# A mail server that accepts the connection but never answers must not hold a worker or a
# request forever.
_SMTP_TIMEOUT_SECONDS = 15


# Waits before the second and third tries when a background send fails.
_ASYNC_RETRY_DELAYS_SECONDS = (2, 10)


def _run_with_retry(func, args, kwargs) -> None:
    attempts = len(_ASYNC_RETRY_DELAYS_SECONDS) + 1
    for attempt in range(1, attempts + 1):
        try:
            func(*args, **kwargs)
            return
        except Exception:
            if attempt == attempts:
                logger.exception("Background email failed after %d attempts: %s", attempts, getattr(func, "__name__", func))
                return
            logger.warning(
                "Background email failed (attempt %d/%d), retrying: %s",
                attempt, attempts, getattr(func, "__name__", func), exc_info=True,
            )
            time.sleep(_ASYNC_RETRY_DELAYS_SECONDS[attempt - 1])


def dispatch_email_async(func, *args, **kwargs) -> None:
    """Submit an email task to the bounded thread pool, retrying briefly if it fails.

    This is for short-lived messages such as one-time codes. Anything that must not be lost
    across a restart belongs in the outbox (``queue_transactional_email``) instead.
    """
    _email_executor.submit(_run_with_retry, func, args, kwargs)


def _smtp_configured() -> bool:
    return bool(settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD)


def _print_for_developer(to: str, subject: str, body: str) -> None:
    """Show an email in the terminal, links included, so sign-in codes can be read without a mail server."""
    with_links = re.sub(r"""<a\s[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>""", r"\2 (\1)", body, flags=re.S)
    plain_text = unescape(re.sub(r"<[^>]+>", "", with_links)).strip()
    line = "=" * 60
    print(f"\n{line}\nEMAIL NOT SENT (no mail server set up). To: {to}\nSubject: {subject}\n{plain_text}\n{line}\n", flush=True)


def _send_email(to: str, subject: str, body: str) -> bool:
    """Send one email. True: the mail server accepted it. False: no mail server is set up, so nothing was sent.

    Raises when a mail server is set up but did not accept the message. The content can hold a one-time code or a
    reset link, so it is only ever printed on a developer's own machine.
    """
    if not _smtp_configured():
        logger.warning("Email not sent: SMTP is not configured. To: %s | Subject: %s", to, subject)
        if settings.ENV.strip().lower() == "development":
            _print_for_developer(to, subject, body)
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = settings.SMTP_FROM
    msg["To"] = to
    msg.attach(MIMEText(body, "html"))

    try:
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=_SMTP_TIMEOUT_SECONDS) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.SMTP_FROM, to, msg.as_string())
        logger.info(f"Email sent to {to}: {subject}")
        return True
    except Exception as e:
        logger.error(f"Failed to send email to {to}: {e}")
        raise


def build_institution_approved(institution_name: str) -> tuple[str, str]:
    subject = "Your institution has been approved on DDVS"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Your institution has been <strong>approved</strong> on the Digital Document Verification System (DDVS).</p>
    <p>You can now log in and start registering documents for verification.</p>
    <p>If you have any questions, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_approved(institution_name: str, to_email: str) -> None:
    _send_email(to_email, *build_institution_approved(institution_name))


def build_institution_more_info_requested(institution_name: str, message: str) -> tuple[str, str]:
    subject = "DDVS Registration Update: Action Required"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Our platform administrators have reviewed your registration request for the Digital Document Verification System (DDVS) and require additional information:</p>
    <blockquote style="background-color: #f8fafc; border-left: 4px solid #0284c7; padding: 12px; margin: 16px 0;">
      {escape(message)}
    </blockquote>
    <p>Please reply to this email or contact support at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a> to update your application.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_more_info_requested(institution_name: str, to_email: str, message: str) -> None:
    _send_email(to_email, *build_institution_more_info_requested(institution_name, message))


def build_institution_suspended(institution_name: str) -> tuple[str, str]:
    subject = "Your institution account has been suspended on DDVS"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Your institution account on the Digital Document Verification System (DDVS) has been <strong>suspended</strong>.</p>
    <p>Your users will not be able to log in or register documents until the suspension is lifted.</p>
    <p>To appeal or get more information, please contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_suspended(institution_name: str, to_email: str) -> None:
    _send_email(to_email, *build_institution_suspended(institution_name))


def build_institution_reactivated(institution_name: str) -> tuple[str, str]:
    subject = "Your institution account has been reactivated on DDVS"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Your institution account on the Digital Document Verification System (DDVS) has been <strong>reactivated</strong>.</p>
    <p>You can now log in and continue registering documents.</p>
    <p>If you have any questions, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_reactivated(institution_name: str, to_email: str) -> None:
    _send_email(to_email, *build_institution_reactivated(institution_name))


def build_institution_registration_received(institution_name: str) -> tuple[str, str]:
    subject = "We received your DDVS registration request"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Thank you for submitting your registration request to the Digital Document Verification System (DDVS).</p>
    <p>Our admin team will review your application and contact you once a decision has been made.</p>
    <p>If you have any questions in the meantime, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_registration_received(institution_name: str, to_email: str) -> None:
    _send_email(to_email, *build_institution_registration_received(institution_name))


def build_institution_rejected(institution_name: str, reason: str = "") -> tuple[str, str]:
    subject = "Your DDVS registration request was not approved"
    reason_line = f"<p><strong>Reason:</strong> {escape(reason)}</p>" if reason else ""
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>After review, your registration request to the Digital Document Verification System (DDVS) could not be approved at this time.</p>
    {reason_line}
    <p>If you believe this is a mistake or would like to appeal, please contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_institution_rejected(institution_name: str, to_email: str, reason: str = "") -> None:
    _send_email(to_email, *build_institution_rejected(institution_name, reason))


def build_document_revoked_holder_notice(
    holder_name: str,
    public_document_id: str,
    institution_name: str,
    reason: str = "",
) -> tuple[str, str]:
    subject = f"Important: Your document {public_document_id} has been revoked"
    reason_line = f"<p><strong>Reason given by institution:</strong> {escape(reason)}</p>" if reason else ""
    body = f"""
    <p>Dear {escape(holder_name)},</p>
    <p>We are writing to inform you that the following document issued by <strong>{escape(institution_name)}</strong>
    has been <strong>revoked</strong> on the Digital Document Verification System (DDVS).</p>
    <p><strong>Document ID:</strong> {escape(public_document_id)}</p>
    {reason_line}
    <p>If you believe this revocation is incorrect, you can visit the DDVS verification page for your document
    and use the <em>Flag as Disputed</em> option, or contact the issuing institution directly.</p>
    <p>For further assistance, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_document_revoked_holder_notice(
    holder_name: str,
    to_email: str,
    public_document_id: str,
    institution_name: str,
    reason: str = "",
) -> None:
    _send_email(to_email, *build_document_revoked_holder_notice(holder_name, public_document_id, institution_name, reason))


def build_document_disputed_institution_notice(
    institution_name: str,
    public_document_id: str,
    holder_name: str,
) -> tuple[str, str]:
    subject = f"DDVS: Document {public_document_id} has been disputed"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>The following document issued by your institution has been <strong>flagged as disputed</strong>
    by the document holder on the Digital Document Verification System (DDVS).</p>
    <ul>
      <li><strong>Document ID:</strong> {escape(public_document_id)}</li>
      <li><strong>Holder Name:</strong> {escape(holder_name)}</li>
    </ul>
    <p>The holder believes the revocation of this document is incorrect.
    Please review the case and take appropriate action in your DDVS dashboard.</p>
    <p>If you need assistance, contact us at <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_document_disputed_institution_notice(
    institution_name: str,
    to_email: str,
    public_document_id: str,
    holder_name: str,
) -> None:
    _send_email(to_email, *build_document_disputed_institution_notice(institution_name, public_document_id, holder_name))


def send_new_user_welcome(
    to_email: str,
    institution_name: str,
    role: str,
    temp_password: str,
) -> bool:
    role_label = role.replace("_", " ").title()
    subject = f"Welcome to DDVS — your {role_label} account is ready"
    body = f"""
    <p>Hello,</p>
    <p>A <strong>{role_label}</strong> account has been created for you on the
    Digital Document Verification System (DDVS) for <strong>{institution_name}</strong>.</p>
    <p><strong>Login email:</strong> {to_email}<br>
    <strong>Temporary password:</strong> <span style="font-family:monospace;">{temp_password}</span></p>
    <p>Please log in and change your password immediately.</p>
    <p>Login at: <a href="{settings.VERIFY_BASE_URL.replace('/verify', '')}/login">
    {settings.VERIFY_BASE_URL.replace('/verify', '')}/login</a></p>
    <p>If you did not expect this email, contact us at
    <a href="mailto:{settings.SUPPORT_EMAIL}">{settings.SUPPORT_EMAIL}</a>.</p>
    <br>
    <p>DDVS Team</p>
    """
    return _send_email(to_email, subject, body)


def send_admin_security_alert(subject: str, body: str) -> None:
    _send_email(settings.SUPER_ADMIN_EMAIL, subject, body)


def send_document_otp_code(
    to_email: str,
    public_document_id: str,
    otp_code: str,
) -> None:
    subject = f"Your DDVS verification code for {public_document_id}"
    body = f"""
    <p>Dear document holder,</p>
    <p>A one-time verification code was requested for your document on the Digital Document Verification System (DDVS).</p>
    <p><strong>Document ID:</strong> {public_document_id}</p>
    <p><strong>Verification code:</strong> <span style=\"font-family:monospace; font-size:1.2em;\">{otp_code}</span></p>
    <p>This code expires in {settings.OTP_CODE_TTL_SECONDS // 60} minutes.</p>
    <p>If you did not request this code, please contact the issuing institution immediately.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def build_document_registered_student_notice(
    holder_name: str,
    to_email: str,
    public_document_id: str,
    institution_name: str,
    document_type: str,
) -> tuple[str, str]:
    """The subject and body of the email a holder gets when a document is issued to them."""
    from html import escape
    from urllib.parse import quote
    subject = f"Your credential {public_document_id} has been issued by {institution_name}"
    verify_url = f"{settings.VERIFY_BASE_URL}/{quote(public_document_id, safe='')}"
    portal_url = f"{settings.VERIFY_BASE_URL.replace('/verify', '')}/student/login"
    # Names come from spreadsheets and forms, so they are written as text, not as markup.
    body = f"""
    <p>Dear {escape(holder_name)},</p>
    <p>We are pleased to inform you that a new digital credential has been issued to you by <strong>{escape(institution_name)}</strong>
    on the Digital Document Verification System (DDVS).</p>
    <ul>
      <li><strong>Document ID:</strong> {escape(public_document_id)}</li>
      <li><strong>Document Type:</strong> {escape(document_type)}</li>
    </ul>
    <p>You can verify this document and access its details online at: <a href="{verify_url}">{verify_url}</a></p>
    <p>You can also log in to your personal Student Portal using your email to view all your registered credentials and download your official PDF: <a href="{portal_url}">{portal_url}</a></p>
    <br>
    <p>Best regards,</p>
    <p>DDVS Team</p>
    """
    return subject, body


def send_document_registered_student_notice(
    holder_name: str,
    to_email: str,
    public_document_id: str,
    institution_name: str,
    document_type: str,
) -> None:
    subject, body = build_document_registered_student_notice(
        holder_name, to_email, public_document_id, institution_name, document_type
    )
    _send_email(to_email, subject, body)


def send_student_portal_login_otp(
    to_email: str,
    otp_code: str,
) -> None:
    subject = "Your Student Portal verification code"
    body = f"""
    <p>Hello,</p>
    <p>A verification code was requested to log into your Student Portal on the Digital Document Verification System (DDVS).</p>
    <p><strong>Verification code:</strong> <span style="font-family:monospace; font-size:1.2em; font-weight:bold;">{otp_code}</span></p>
    <p>This code expires in {settings.OTP_CODE_TTL_SECONDS // 60} minutes.</p>
    <p>If you did not request this, you can safely ignore this email.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)



# Throttle verification notices: at most 1 email per document per hour.
# Prevents inbox flooding when a document is verified many times in quick succession.
# Dict is capped at 10,000 entries — oldest entries are evicted when the cap is hit
# to prevent unbounded memory growth on busy servers.
_verification_notice_sent: dict[str, float] = {}
_VERIFICATION_NOTICE_COOLDOWN_SECONDS = 3600  # 1 hour
_VERIFICATION_NOTICE_MAX_ENTRIES = 10_000


def send_document_verification_notice(
    institution_name: str,
    to_email: str,
    public_document_id: str,
    verifier_ip: str,
    checked_at: str,
    outcome: str,
) -> None:
    import time
    now = time.monotonic()
    last_sent = _verification_notice_sent.get(public_document_id)
    if last_sent is not None and now - last_sent < _VERIFICATION_NOTICE_COOLDOWN_SECONDS:
        logger.debug(
            "[EMAIL] Verification notice suppressed for %s (cooldown active)",
            public_document_id,
        )
        return
    # Evict oldest entries when the cap is reached
    if len(_verification_notice_sent) >= _VERIFICATION_NOTICE_MAX_ENTRIES:
        oldest_key = min(_verification_notice_sent, key=_verification_notice_sent.__getitem__)
        del _verification_notice_sent[oldest_key]
    _verification_notice_sent[public_document_id] = now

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


def build_document_pending_approval_admin_notice(
    institution_name: str,
    holder_name: str,
    document_type: str,
    public_document_id: str,
    submitted_by_email: str,
    dashboard_url: str,
) -> tuple[str, str]:
    """Tell the institution admin that a registrar has submitted a document for approval."""
    subject = f"Action required: New document pending your approval — {public_document_id}"
    body = f"""
    <p>Dear {escape(institution_name)} Admin,</p>
    <p>A registrar has submitted a new document that requires your review and approval before it becomes active on DDVS.</p>
    <ul>
      <li><strong>Document ID:</strong> {escape(public_document_id)}</li>
      <li><strong>Holder Name:</strong> {escape(holder_name)}</li>
      <li><strong>Document Type:</strong> {escape(document_type)}</li>
      <li><strong>Submitted by:</strong> {escape(submitted_by_email)}</li>
    </ul>
    <p>Please log in to your dashboard to review and approve or reject this document:</p>
    <p><a href="{escape(dashboard_url, quote=True)}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Review Pending Documents</a></p>
    <p>Until approved, this document will not be publicly visible or verifiable.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_document_pending_approval_admin_notice(
    institution_name: str,
    to_email: str,
    holder_name: str,
    document_type: str,
    public_document_id: str,
    submitted_by_email: str,
    dashboard_url: str,
) -> None:
    _send_email(to_email, *build_document_pending_approval_admin_notice(
        institution_name, holder_name, document_type, public_document_id, submitted_by_email, dashboard_url,
    ))


def send_bulk_pending_approval_admin_notice(
    institution_name: str,
    to_email: str,
    pending_count: int,
    submitted_by_email: str,
    dashboard_url: str,
) -> None:
    _send_email(to_email, *build_bulk_pending_approval_admin_notice(
        institution_name, pending_count, submitted_by_email, dashboard_url,
    ))


def build_bulk_pending_approval_admin_notice(
    institution_name: str,
    pending_count: int,
    submitted_by_email: str,
    dashboard_url: str,
) -> tuple[str, str]:
    """Tell an institution admin once after a registrar's bulk submission commits."""
    safe_institution_name = escape(institution_name)
    safe_submitted_by_email = escape(submitted_by_email)
    safe_dashboard_url = escape(dashboard_url, quote=True)
    label = "document" if pending_count == 1 else "documents"
    subject = f"Action required: {pending_count} new {label} pending your approval"
    body = f"""
    <p>Dear {safe_institution_name} Admin,</p>
    <p>A registrar submitted {pending_count} {label} that require review before they become active on DDVS.</p>
    <p><strong>Submitted by:</strong> {safe_submitted_by_email}</p>
    <p>Please log in to your dashboard to review the pending documents:</p>
    <p><a href="{safe_dashboard_url}" style="display:inline-block;padding:10px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;">Review Pending Documents</a></p>
    <p>These documents are not publicly visible or verifiable until approved.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def document_rejected_notice(
    public_document_id: str,
    holder_name: str,
    reason: str,
) -> tuple[str, str]:
    """Subject and body telling a registrar an admin rejected their pending submission."""
    subject = f"Your submission {public_document_id} was not approved"
    body = f"""
    <p>Your submission <strong>{escape(public_document_id)}</strong> ({escape(holder_name)}) was reviewed and was
    <strong>not approved</strong>. It has been removed and was never issued.</p>
    <p><strong>Reason:</strong> {escape(reason)}</p>
    <p>You can correct the details and submit it again.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def dispute_outcome_holder_notice(
    public_document_id: str,
    holder_name: str,
    institution_name: str,
    reinstated: bool,
    note: str | None,
) -> tuple[str, str]:
    """Subject and body telling the holder how their dispute of a revocation was decided."""
    if reinstated:
        subject = f"Your document {public_document_id} has been reinstated"
        outcome = "The revocation was withdrawn and your document is <strong>valid again</strong>."
    else:
        subject = f"Your dispute of {public_document_id} was reviewed: it remains revoked"
        outcome = "The revocation was <strong>upheld</strong>: the document remains revoked."
    note_line = f"<p><strong>Note from the institution:</strong> {escape(note)}</p>" if note else ""
    body = f"""
    <p>Dear {escape(holder_name)},</p>
    <p>{escape(institution_name)} reviewed your dispute of document <strong>{escape(public_document_id)}</strong>.
    {outcome}</p>
    {note_line}
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def student_email_changed_notice(student_name: str, institution_name: str) -> tuple[str, str]:
    """Subject and body for the OLD address when an institution changes the email on a student record.

    It deliberately does not name the new address.
    """
    subject = f"The contact email on your {institution_name} record was changed"
    body = f"""
    <p>Dear {escape(student_name)},</p>
    <p>{escape(institution_name)} changed the contact email on your student record. Access to your DDVS documents
    follows the email on the record, so this address no longer gives access to them.</p>
    <p>If you did not expect this, please contact {escape(institution_name)} straight away.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def revoke_request_admin_notice(
    institution_name: str,
    public_document_id: str,
    holder_name: str,
    requested_by_email: str,
    reason: str,
    dashboard_url: str,
) -> tuple[str, str]:
    """Subject and body telling an institution admin that a registrar wants a credential revoked."""
    subject = f"Action required: revocation requested for {public_document_id}"
    body = f"""
    <p>Dear {escape(institution_name)} Admin,</p>
    <p>A registrar has asked for the following credential to be revoked. It stays valid and verifiable until you decide.</p>
    <ul>
      <li><strong>Document ID:</strong> {escape(public_document_id)}</li>
      <li><strong>Holder:</strong> {escape(holder_name)}</li>
      <li><strong>Requested by:</strong> {escape(requested_by_email)}</li>
      <li><strong>Reason given:</strong> {escape(reason)}</li>
    </ul>
    <p><a href="{escape(dashboard_url, quote=True)}" style="display:inline-block;padding:10px 20px;background:#084b7e;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;">Review the request</a></p>
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def revoke_request_decision_notice(
    public_document_id: str,
    holder_name: str,
    approved: bool,
    note: str | None,
) -> tuple[str, str]:
    """Subject and body telling the registrar how the admin decided their revocation request."""
    outcome = "approved and the credential is now revoked" if approved else "declined and the credential stays valid"
    subject = f"Your revocation request for {public_document_id} was {'approved' if approved else 'declined'}"
    note_line = f"<p><strong>Note from the admin:</strong> {escape(note)}</p>" if note else ""
    body = f"""
    <p>Your request to revoke <strong>{escape(public_document_id)}</strong> ({escape(holder_name)}) was {outcome}.</p>
    {note_line}
    <br>
    <p>DDVS Team</p>
    """
    return subject, body


def send_password_reset_email(to_email: str, reset_url: str) -> None:
    subject = "Reset your DDVS password"
    body = f"""
    <p>We received a request to reset the password for your DDVS account ({to_email}).</p>
    <p><a href="{reset_url}">Click here to choose a new password</a>. This link expires in 2 hours.</p>
    <p>If you did not request this, you can ignore this email — your password will stay the same.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def build_support_message_received(institution_name: str, subject: str) -> tuple[str, str]:
    subject_line = "We received your message — DDVS support"
    body = f"""
    <p>Dear {escape(institution_name)} team,</p>
    <p>Thank you for contacting DDVS. We received your message: <strong>{escape(subject)}</strong>.</p>
    <p>Our administration team will review it and respond as soon as possible.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject_line, body


def send_support_message_received(institution_name: str, to_email: str, subject: str) -> None:
    _send_email(to_email, *build_support_message_received(institution_name, subject))


def send_admin_support_alert(
    institution_name: str,
    institution_code: str,
    sender_email: str,
    subject: str,
    body: str,
    admin_email: str,
) -> None:
    _send_email(admin_email, *build_admin_support_alert(institution_name, institution_code, sender_email, subject, body))


def build_admin_support_alert(
    institution_name: str,
    institution_code: str,
    sender_email: str,
    subject: str,
    body: str,
) -> tuple[str, str]:
    safe_name = escape(institution_name)
    safe_code = escape(institution_code)
    safe_sender = escape(sender_email)
    safe_subject = escape(subject)
    safe_body = escape(body).replace("\n", "<br>")
    subject_line = f"[DDVS Support] {institution_name}: {subject}"
    html = f"""
    <p><strong>New institution support message</strong></p>
    <ul>
      <li><strong>Institution:</strong> {safe_name} ({safe_code})</li>
      <li><strong>From:</strong> {safe_sender}</li>
      <li><strong>Subject:</strong> {safe_subject}</li>
    </ul>
    <p>{safe_body}</p>
    <p>Log in to the DDVS admin portal to view and mark as read.</p>
    """
    return subject_line, html


def send_support_reply_notification(
    to_email: str,
    institution_name: str,
    subject: str,
    reply_body: str,
) -> None:
    _send_email(to_email, *build_support_reply_notification(institution_name, subject, reply_body))


def build_support_reply_notification(institution_name: str, subject: str, reply_body: str) -> tuple[str, str]:
    safe_name = escape(institution_name or "your institution")
    safe_subject = escape(subject or "")
    safe_body = escape(reply_body or "").replace("\n", "<br>")
    subject_line = "DDVS admin replied to your support message"
    html = f"""
    <p>Dear {safe_name} team,</p>
    <p>The DDVS administration team replied to your message: <strong>{safe_subject}</strong>.</p>
    <p>{safe_body}</p>
    <p>Sign in to DDVS and open <strong>My messages</strong> to read it in the portal.</p>
    <br>
    <p>DDVS Team</p>
    """
    return subject_line, html


def send_subscription_reminder(
    institution_name: str,
    to_email: str,
    plan_name: str,
    days_left: int,
    period_end: str,
) -> None:
    if days_left == 0:
        subject = f"Your DDVS {plan_name} plan expires today"
        when = "today"
    else:
        subject = f"Your DDVS {plan_name} plan expires in {days_left} day(s)"
        when = f"in {days_left} day(s) (on {period_end})"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>Your <strong>{plan_name}</strong> subscription on DDVS expires {when}.</p>
    <p>Renew from <strong>Plan &amp; Billing</strong> in your dashboard to keep your current limits.</p>
    <p>If your plan expires without renewal, your institution will automatically move to the <strong>Free</strong> plan (up to 50 documents per month). Existing verified documents remain accessible — only new registration limits change.</p>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)


def send_subscription_expired_downgrade(
    institution_name: str,
    to_email: str,
    previous_plan: str,
    free_doc_limit: int,
) -> None:
    subject = "Your DDVS plan has moved to Free — action optional"
    body = f"""
    <p>Dear {institution_name} team,</p>
    <p>Your <strong>{previous_plan}</strong> subscription has ended. Your institution has been moved to the <strong>Free</strong> plan automatically.</p>
    <ul>
      <li>You can still log in and verify existing documents.</li>
      <li>New document registration is limited to <strong>{free_doc_limit} documents per month</strong>.</li>
      <li>Upgrade anytime from <strong>Plan &amp; Billing</strong> to restore higher limits immediately.</li>
    </ul>
    <br>
    <p>DDVS Team</p>
    """
    _send_email(to_email, subject, body)
