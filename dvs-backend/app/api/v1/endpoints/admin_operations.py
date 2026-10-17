"""Operator communication and audited, read-only institution diagnostics."""
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import require_active_roles, require_roles
from app.core.database import get_db
from app.core.responses import success_response
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.admin_operations import AnnouncementCreate, SupportViewRequest
from app.services.announcement_service import (
    list_announcements,
    publish_announcement,
    withdraw_announcement,
)
from app.services.support_view_service import build_support_view

router = APIRouter()


@router.get("/admin/announcements")
def admin_announcements(request: Request, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
                        db: Session = Depends(get_db), actor: User = Depends(require_roles(UserRole.super_admin))):
    return success_response(list_announcements(db, include_inactive=True, limit=limit, offset=offset), request.state.request_id)


@router.post("/admin/announcements", status_code=201)
def create_announcement(payload: AnnouncementCreate, request: Request, db: Session = Depends(get_db),
                        actor: User = Depends(require_roles(UserRole.super_admin))):
    return success_response(publish_announcement(db, payload, actor), request.state.request_id)


@router.post("/admin/announcements/{announcement_id}/withdraw")
def archive_announcement(announcement_id: UUID, request: Request, db: Session = Depends(get_db),
                         actor: User = Depends(require_roles(UserRole.super_admin))):
    return success_response(withdraw_announcement(db, announcement_id, actor), request.state.request_id)


@router.get("/institutions/announcements")
def institution_announcements(request: Request, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
                              db: Session = Depends(get_db),
                              actor: User = Depends(require_active_roles(UserRole.institution_admin, UserRole.registrar, UserRole.auditor))):
    return success_response(list_announcements(db, limit=limit, offset=offset, for_audience="institutions"), request.state.request_id)


@router.get("/public/announcements")
def public_announcements(request: Request, db: Session = Depends(get_db)):
    """Notices meant for the public website (no sign-in). Only live ones, newest first, at most three."""
    return success_response(list_announcements(db, limit=3, offset=0, for_audience="public"), request.state.request_id)


@router.post("/admin/institutions/{institution_id}/support-view")
def open_support_view(institution_id: UUID, payload: SupportViewRequest, request: Request,
                      db: Session = Depends(get_db), actor: User = Depends(require_roles(UserRole.super_admin))):
    return success_response(build_support_view(db, institution_id, actor=actor, reason=payload.reason), request.state.request_id)
