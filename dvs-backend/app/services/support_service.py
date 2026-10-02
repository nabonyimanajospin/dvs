from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.institution import Institution
from app.models.support import SupportMessage
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.email_service import send_admin_support_alert, send_support_message_received


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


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

    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    if not inst:
        raise HTTPException(status_code=404, detail="Institution not found")

    row = SupportMessage(
        institution_id=institution_id,
        sender_user_id=sender.id,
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
        actor_role=sender.role.value,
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
        pass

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
        pass

    return _message_to_dict(row, inst_name=inst.name, sender_email=sender.email)


def list_institution_support_messages(db: Session, institution_id: UUID) -> list[dict]:
    rows = (
        db.query(SupportMessage)
        .filter(SupportMessage.institution_id == institution_id)
        .order_by(SupportMessage.created_at.desc())
        .limit(50)
        .all()
    )
    inst = db.query(Institution).filter(Institution.id == institution_id).first()
    inst_name = inst.name if inst else ""
    sender_ids = {r.sender_user_id for r in rows}
    senders = {u.id: u.email for u in db.query(User).filter(User.id.in_(sender_ids)).all()} if sender_ids else {}
    return [_message_to_dict(r, inst_name=inst_name, sender_email=senders.get(r.sender_user_id, "")) for r in rows]


def list_admin_support_messages(db: Session, *, unread_only: bool = False) -> dict:
    q = db.query(SupportMessage).order_by(SupportMessage.created_at.desc())
    if unread_only:
        q = q.filter(SupportMessage.admin_read_at.is_(None), SupportMessage.status == "open")
    rows = q.limit(200).all()

    inst_ids = {r.institution_id for r in rows}
    inst_map = {i.id: i for i in db.query(Institution).filter(Institution.id.in_(inst_ids)).all()} if inst_ids else {}
    sender_ids = {r.sender_user_id for r in rows}
    senders = {u.id: u.email for u in db.query(User).filter(User.id.in_(sender_ids)).all()} if sender_ids else {}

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
    row.status = "read"
    write_audit_log(
        db,
        action="support.message_read",
        target_type="support_message",
        target_id=str(message_id),
        actor_user_id=actor.id,
        actor_role=actor.role.value,
    )
    db.commit()
    inst = db.query(Institution).filter(Institution.id == row.institution_id).first()
    sender = db.query(User).filter(User.id == row.sender_user_id).first()
    return _message_to_dict(
        row,
        inst_name=inst.name if inst else "",
        institution_code=inst.code if inst else "",
        sender_email=sender.email if sender else "",
    )


def _message_to_dict(
    row: SupportMessage,
    *,
    inst_name: str,
    sender_email: str,
    institution_code: str = "",
) -> dict:
    return {
        "id": str(row.id),
        "institution_id": str(row.institution_id),
        "institution_name": inst_name,
        "institution_code": institution_code,
        "sender_email": sender_email,
        "subject": row.subject,
        "body": row.body,
        "status": row.status,
        "admin_read_at": row.admin_read_at.isoformat() if row.admin_read_at else None,
        "created_at": row.created_at.isoformat(),
    }
