"""Two small routes for the people and machines that run the platform, outside the signed-in screens.

GET  /system/status           anyone: is the platform in maintenance mode? (what the website banner reads)
POST /ops/backup-heartbeat    the backup script, with the operations token: "a good backup just finished"
"""
import hmac
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.responses import success_response
from app.services import maintenance
from app.services import system_settings as store

router = APIRouter()


@router.get("/system/status")
def public_system_status(request: Request):
    state = maintenance.get_state()
    return success_response(
        data={"maintenance": {"enabled": state["enabled"], "message": maintenance.public_message(state) if state["enabled"] else ""}},
        request_id=getattr(request.state, "request_id", None),
    )


class BackupReport(BaseModel):
    stamp: str = Field(default="", max_length=40)
    size_bytes: int | None = Field(default=None, ge=0)


def _check_operations_token(request: Request) -> None:
    """The same secret that protects /metrics. Without one configured, reporting is simply switched off."""
    expected = settings.METRICS_TOKEN
    if not expected:
        raise HTTPException(status_code=403, detail="Backup reporting is not set up on this server (METRICS_TOKEN is empty).")
    header = request.headers.get("Authorization", "")
    presented = header[7:].strip() if header.lower().startswith("bearer ") else ""
    if not presented or not hmac.compare_digest(presented.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")


@router.post("/ops/backup-heartbeat")
def backup_heartbeat(report: BackupReport, request: Request, db: Session = Depends(get_db)):
    """Called by infra/backup/backup.sh as its very last step, only after every earlier step succeeded."""
    _check_operations_token(request)
    store.set_setting(
        db,
        store.BACKUP,
        {"last_success_at": datetime.now(timezone.utc).replace(tzinfo=None).isoformat(), "stamp": report.stamp, "size_bytes": report.size_bytes},
    )
    db.commit()
    return success_response(data={"recorded": True}, request_id=getattr(request.state, "request_id", None))
