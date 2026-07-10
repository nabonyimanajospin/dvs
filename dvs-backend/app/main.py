from contextlib import asynccontextmanager
from pathlib import Path

from app.core.logging_config import configure_logging

configure_logging()

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.database import SessionLocal
from app.core.exceptions import (
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.core.security import hash_password
from app import models  # noqa: F401
from app.middleware.request_id import attach_request_id
from app.middleware.security_headers import add_security_headers
from app.middleware.csrf import validate_csrf
from app.models.enums import UserRole
from app.models.user import User

if settings.SENTRY_DSN:
    import sentry_sdk
    sentry_sdk.init(dsn=settings.SENTRY_DSN, traces_sample_rate=0.2)

Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.QR_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.STAMPED_DIR).mkdir(parents=True, exist_ok=True)


def _seed_super_admin() -> None:
    db: Session = SessionLocal()
    try:
        row = db.query(User).filter(User.email == settings.SUPER_ADMIN_EMAIL.lower()).first()
        if row:
            return
        admin = User(
            email=settings.SUPER_ADMIN_EMAIL.lower(),
            password_hash=hash_password(settings.SUPER_ADMIN_PASSWORD[:72]),
            role=UserRole.super_admin,
            institution_id=None,
            is_active=True,
        )
        db.add(admin)
        db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    _seed_super_admin()
    yield


app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["*"],
)

app.middleware("http")(attach_request_id)
app.middleware("http")(validate_csrf)
app.middleware("http")(add_security_headers)
app.add_exception_handler(HTTPException, http_exception_handler)
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(Exception, unhandled_exception_handler)
app.include_router(api_router, prefix=settings.API_PREFIX)
app.mount("/assets/qr", StaticFiles(directory=settings.QR_DIR), name="qr-assets")
# NOTE: stamped PDFs are served only via the authenticated /documents/{id}/download endpoint
# No open static mount for stamped PDFs — prevents unauthenticated file access


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "app": settings.APP_NAME}


@app.get("/health/detailed")
def detailed_health() -> dict:
    checks: dict[str, str] = {"app": "ok"}
    db: Session = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except SQLAlchemyError:
        checks["database"] = "error"
    finally:
        db.close()

    checks["storage"] = "ok" if Path(settings.UPLOAD_DIR).exists() else "error"
    if settings.REDIS_URL:
        try:
            import redis as redis_lib
            r = redis_lib.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5)
            r.ping()
            checks["redis"] = "ok"
        except Exception:
            checks["redis"] = "error"
    else:
        checks["redis"] = "not_configured"
    status = "ok" if all(value in {"ok", "not_configured"} for value in checks.values()) else "degraded"
    return {"status": status, "checks": checks, "app": settings.APP_NAME}
