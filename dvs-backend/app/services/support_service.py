from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.enums import UserRole
from app.models.institution import Institution
from app.models.support import SupportMessage, SupportReply
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.email_service import (
    send_admin_support_alert,
    send_support_message_received,
    send_support_reply_notification,
)

SUPPORT_MESSAGES_PER_HOUR = 10
_STAFF_ROLES = {UserRole.institution_admin, UserRole.registrar, UserRole.auditor}


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _role_value(user: User) -> str:
    role = getattr(user, "role", None)
    return str(getattr(role, "value", role) or "unknown")


def _enforce_send_rate_limit(db: Session, sender: User) -> None:
    window_start = _now() - timedelta(hours=1)
    recent = (
        db.query(SupportMessage)
        .filter(
            SupportMessage.sender_user_id == sender.id,
            SupportMessage.created_at >= window_start,
        )
        .count()
    )
    if recent >= SUPPORT_MESSAGES_PER_HOUR:
        raise HTTPException(
            status_code=429,
            detail=f"You can send at most {SUPPORT_MESSAGES_PER_HOUR} support messages per hour",
        )


def create_support_message(
    db: Session,
    *,
    institution_id: UUID,
    sender: User,
    subject: str,
    body: str,
) -> dict:
    subject = subject.strip()
    body = body.strip()
    if len(subject) < 3:
        raise HTTPException(status_code=400, detail="Subject is too short")
    if len(body) < 10:
        raise HTTPException(status_code=400, detail="Please write a bit more detail in your message")
    if getattr(sender, "role", None) not in _STAFF_ROLES:
        raise HTTPException(status_code=403, detail="Insufficient permissions")
    if not institution_id or sender.institution_id != institution_id:
        raise HTTPException(status_code=403, detail="Insufficient permissions")

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    _enforce_send_rate_limit(db, sender)

    row = SupportMessage(
        institution_id=institution_id,
        sender_user_id=sender.id,
        sender_role=_role_value(sender),
        subject=subject[:200],
        body=body,
        status="open",
    )
    db.add(row)
    write_audit_log(
        db,
        action="support.message_created",
        target_type="support_message",
        target_id=str(row.id),
        actor_user_id=sender.id,
        actor_role=_role_value(sender),
        metadata={"institution_id": str(institution_id), "subject": subject[:80]},
    )
    db.commit()
    db.refresh(row)

    try:
        send_support_message_received(
            institution_name=inst.name,
            to_email=inst.official_email,
            subject=subject,
        )
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)

    try:
        send_admin_support_alert(
            institution_name=inst.name,
            institution_code=inst.code,
            sender_email=sender.email,
            subject=subject,
            body=body,
            admin_email=settings.SUPER_ADMIN_EMAIL,
        )
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)

    return _message_to_dict(row, inst_name=inst.name, sender_email=sender.email, replies=[])


def list_institution_support_messages(db: Session, actor: User) -> list[dict]:
    if not actor.institution_id:
        raise HTTPException(status_code=403, detail="Insufficient permissions")

    q = db.query(SupportMessage).filter(SupportMessage.institution_id == actor.institution_id)
    if actor.role != UserRole.institution_admin:
        q = q.filter(SupportMessage.sender_user_id == actor.id)
    rows = q.order_by(SupportMessage.created_at.desc()).limit(50).all()

    inst = db.query(Institution).filter(Institution.id == actor.institution_id).first()
    inst_name = inst.name if inst else ""
    sender_ids = {r.sender_user_id for r in rows}
    senders = {u.id: u.email for u in db.query(User).filter(User.id.in_(sender_ids)).all()} if sender_ids else {}
    replies_by_message = _replies_for_messages(db, [r.id for r in rows])
    return [
        _message_to_dict(
            r,
            inst_name=inst_name,
            sender_email=senders.get(r.sender_user_id, ""),
            replies=replies_by_message.get(r.id, []),
        )
        for r in rows
    ]


def list_admin_support_messages(db: Session, *, unread_only: bool = False) -> dict:
    q = db.query(SupportMessage).order_by(SupportMessage.created_at.desc())
    if unread_only:
        q = q.filter(SupportMessage.admin_read_at.is_(None), SupportMessage.status == "open")
    rows = q.limit(200).all()

    inst_ids = {r.institution_id for r in rows}
    inst_map = {i.id: i for i in db.query(Institution).filter(Institution.id.in_(inst_ids)).all()} if inst_ids else {}
    sender_ids = {r.sender_user_id for r in rows}
    senders = {u.id: u.email for u in db.query(User).filter(User.id.in_(sender_ids)).all()} if sender_ids else {}
    replies_by_message = _replies_for_messages(db, [r.id for r in rows], include_author_email=True)

    unread_count = (
        db.query(SupportMessage)
        .filter(SupportMessage.admin_read_at.is_(None), SupportMessage.status == "open")
        .count()
    )

    return {
        "unread_count": unread_count,
        "messages": [
            _message_to_dict(
                r,
                inst_name=inst_map[r.institution_id].name if r.institution_id in inst_map else "",
                institution_code=inst_map[r.institution_id].code if r.institution_id in inst_map else "",
                sender_email=senders.get(r.sender_user_id, ""),
                replies=replies_by_message.get(r.id, []),
            )
            for r in rows
        ],
    }


def mark_support_message_read(db: Session, message_id: UUID, *, actor: User) -> dict:
    row = db.query(SupportMessage).filter(SupportMessage.id == message_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Message not found")
    if row.admin_read_at is None:
        row.admin_read_at = _now()
    if row.status == "open":
        row.status = "read"
    write_audit_log(
        db,
        action="support.message_read",
        target_type="support_message",
        target_id=str(message_id),
        actor_user_id=actor.id,
        actor_role=_role_value(actor),
    )
    db.commit()
    return _admin_message_dict(db, row)


def reply_to_support_message(db: Session, message_id: UUID, *, actor: User, body: str) -> dict:
    body = body.strip()
    if len(body) < 10:
        raise HTTPException(status_code=400, detail="Please write a bit more detail in your reply")
    if len(body) > 5000:
        raise HTTPException(status_code=400, detail="Reply is too long")

    row = db.query(SupportMessage).filter(SupportMessage.id == message_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Message not found")

    if row.admin_read_at is None:
        row.admin_read_at = _now()
    row.status = "answered"

    reply = SupportReply(
        message_id=row.id,
        author_user_id=actor.id,
        author_role=_role_value(actor),
        body=body,
    )
    db.add(reply)
    db.flush()
    write_audit_log(
        db,
        action="support.reply_created",
        target_type="support_message",
        target_id=str(message_id),
        actor_user_id=actor.id,
        actor_role=_role_value(actor),
        metadata={"reply_id": str(reply.id)},
    )
    db.commit()
    db.refresh(row)
    db.refresh(reply)

    inst = db.query(Institution).filter(Institution.id == row.institution_id).first()
    sender = db.query(User).filter(User.id == row.sender_user_id).first()
    try:
        if sender and sender.email:
            send_support_reply_notification(
                to_email=sender.email,
                institution_name=inst.name if inst else "",
                subject=row.subject,
                reply_body=body,
            )
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)

    return _admin_message_dict(db, row)


def mark_support_replies_read(db: Session, message_id: UUID, *, actor: User) -> dict:
    row = db.query(SupportMessage).filter(SupportMessage.id == message_id).first()
    if not row or row.institution_id != actor.institution_id:
        raise HTTPException(status_code=404, detail="Message not found")
    if actor.role != UserRole.institution_admin and row.sender_user_id != actor.id:
        raise HTTPException(status_code=404, detail="Message not found")

    now = _now()
    replies = (
        db.query(SupportReply)
        .filter(SupportReply.message_id == row.id, SupportReply.read_at.is_(None))
        .all()
    )
    for reply in replies:
        reply.read_at = now
    db.commit()

    inst = db.query(Institution).filter(Institution.id == row.institution_id).first()
    sender = db.query(User).filter(User.id == row.sender_user_id).first()
    return _message_to_dict(
        row,
        inst_name=inst.name if inst else "",
        sender_email=sender.email if sender else "",
        replies=_replies_for_messages(db, [row.id]).get(row.id, []),
    )


def _admin_message_dict(db: Session, row: SupportMessage) -> dict:
    inst = db.query(Institution).filter(Institution.id == row.institution_id).first()
    sender = db.query(User).filter(User.id == row.sender_user_id).first()
    return _message_to_dict(
        row,
        inst_name=inst.name if inst else "",
        institution_code=inst.code if inst else "",
        sender_email=sender.email if sender else "",
        replies=_replies_for_messages(db, [row.id], include_author_email=True).get(row.id, []),
    )


def _replies_for_messages(
    db: Session,
    message_ids: list,
    *,
    include_author_email: bool = False,
) -> dict:
    if not message_ids:
        return {}
    rows = (
        db.query(SupportReply)
        .filter(SupportReply.message_id.in_(message_ids))
        .order_by(SupportReply.created_at.asc())
        .all()
    )
    authors = {}
    if include_author_email:
        author_ids = {r.author_user_id for r in rows}
        if author_ids:
            authors = {u.id: u.email for u in db.query(User).filter(User.id.in_(author_ids)).all()}
    grouped: dict = {mid: [] for mid in message_ids}
    for r in rows:
        grouped.setdefault(r.message_id, []).append(
            {
                "id": str(r.id),
                "author_role": r.author_role,
                "author_email": authors.get(r.author_user_id, "") if include_author_email else None,
                "body": r.body,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "read_at": r.read_at.isoformat() if r.read_at else None,
            }
        )
    return grouped


def _message_to_dict(
    row: SupportMessage,
    *,
    inst_name: str,
    sender_email: str,
    institution_code: str = "",
    replies: list | None = None,
) -> dict:
    reply_rows = replies or []
    unread_replies = sum(1 for r in reply_rows if not r.get("read_at"))
    return {
        "id": str(row.id),
        "institution_id": str(row.institution_id),
        "institution_name": inst_name,
        "institution_code": institution_code,
        "sender_email": sender_email,
        "sender_role": getattr(row, "sender_role", None),
        "subject": row.subject,
        "body": row.body,
        "status": row.status,
        "admin_read_at": row.admin_read_at.isoformat() if row.admin_read_at else None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "replies": reply_rows,
        "unread_reply_count": unread_replies,
    }
