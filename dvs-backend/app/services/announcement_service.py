from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.announcement import Announcement
from app.models.user import User
from app.schemas.admin_operations import AnnouncementCreate
from app.services.audit import write_audit_log


def _now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _iso(value):
    return value.replace(tzinfo=timezone.utc).isoformat() if value else None


def serialize_announcement(row: Announcement) -> dict:
    return {
        "id": str(row.id), "title": row.title, "body": row.body,
        "severity": row.severity, "audience": row.audience,
        "created_at": _iso(row.created_at), "expires_at": _iso(row.expires_at),
        "withdrawn_at": _iso(row.withdrawn_at),
    }


# Who sees what: institution dashboards get "institutions" and "all"; the public site gets "public" and "all".
_AUDIENCES = {"institutions": ("institutions", "all"), "public": ("public", "all")}


def list_announcements(db: Session, *, include_inactive=False, limit=20, offset=0, for_audience: str | None = None):
    query = db.query(Announcement)
    if for_audience in _AUDIENCES:
        query = query.filter(Announcement.audience.in_(_AUDIENCES[for_audience]))
    if not include_inactive:
        query = query.filter(
            Announcement.withdrawn_at.is_(None),
            or_(Announcement.expires_at.is_(None), Announcement.expires_at > _now()),
        )
    total = query.count()
    rows = query.order_by(Announcement.created_at.desc(), Announcement.id.desc()).offset(offset).limit(limit).all()
    return {"items": [serialize_announcement(row) for row in rows], "total": total, "limit": limit, "offset": offset}


def publish_announcement(db: Session, payload: AnnouncementCreate, actor: User):
    expires = payload.expires_at.astimezone(timezone.utc).replace(tzinfo=None) if payload.expires_at else None
    if expires and expires <= _now():
        raise HTTPException(400, "Choose an expiry time in the future")
    row = Announcement(
        title=payload.title, body=payload.body, expires_at=expires, created_by=actor.id,
        severity=payload.severity, audience=payload.audience,
    )
    db.add(row)
    db.flush()
    write_audit_log(db, action="announcement.published", target_type="announcement", target_id=str(row.id),
                    actor_user_id=actor.id, actor_role=actor.role.value,
                    metadata={"title": row.title, "audience": row.audience, "severity": row.severity})
    db.commit()
    return serialize_announcement(row)


def withdraw_announcement(db: Session, announcement_id: UUID, actor: User):
    row = db.query(Announcement).filter(Announcement.id == announcement_id).with_for_update().first()
    if not row:
        raise HTTPException(404, "Announcement not found")
    if row.withdrawn_at is None:
        row.withdrawn_at = _now()
        write_audit_log(db, action="announcement.withdrawn", target_type="announcement", target_id=str(row.id),
                        actor_user_id=actor.id, actor_role=actor.role.value)
        db.commit()
    return serialize_announcement(row)
