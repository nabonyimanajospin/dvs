import json
import os
from contextlib import asynccontextmanager
from pathlib import Path

from app.core.logging_config import configure_logging

configure_logging()

from app.core.config import settings

if settings.SENTRY_DSN:
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration

    sentry_sdk.init(
        dsn=settings.SENTRY_DSN,
        environment=settings.ENV,
        integrations=[FastApiIntegration()],
        traces_sample_rate=0.1 if settings.ENV.lower() == "production" else 1.0,
    )

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError, DataError
from sqlalchemy.orm import Session

from app import models  # noqa: F401
from app.api.v1.router import api_router
from app.core.database import SessionLocal
from app.core.exceptions import (
    data_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.middleware.csrf import validate_csrf
from app.middleware.request_id import attach_request_id
from app.middleware.security_headers import add_security_headers
from app.models.institution import Institution

Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.QR_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.LOGO_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.STAMPED_DIR).mkdir(parents=True, exist_ok=True)


def _seed_super_admin() -> None:
    db: Session = SessionLocal()
    try:
        from app.services.seed_service import seed_super_admin
        seed_super_admin(db)
    finally:
        db.close()


def _seed_demo_data() -> None:
    db: Session = SessionLocal()
    try:
        from app.services.seed_service import seed_demo_data
        seed_demo_data(db)
    finally:
        db.close()


def _is_development_env() -> bool:
    return settings.ENV.lower() in {"development", "dev", "local", "test"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    db: Session = SessionLocal()
    try:
        from app.core.audit_privileges import assert_runtime_cannot_mutate_audit_logs

        assert_runtime_cannot_mutate_audit_logs(db)
    finally:
        db.close()

    _seed_super_admin()
    if _is_development_env() and settings.SEED_DEMO_DATA:
        _seed_demo_data()

    # Start the PDF checker processes now, in the background, so the first upload is not slow.
    # Tests start the app many times and do not need them.
    if not os.environ.get("PYTEST_CURRENT_TEST"):
        import threading

        from app.services.upload_validation import warm_pdf_sandbox

        threading.Thread(target=warm_pdf_sandbox, name="pdf-sandbox-warmup", daemon=True).start()

    # Run self-healing and subscription seeding tasks on startup
    db: Session = SessionLocal()
    try:
        from app.services.admin_service import (
            _ensure_admin_users_for_approved_institutions,
            heal_institution_admin_password_flags,
        )
        from app.services.billing_service import (
            ensure_institution_subscription,
            process_subscription_reminders_and_expiry,
            seed_subscription_plans,
        )
        from app.services.trial_service import (
            evaluate_all_institution_trials,
            seed_default_pricing_tiers,
        )

        seed_subscription_plans(db)
        seed_default_pricing_tiers(db)
        _ensure_admin_users_for_approved_institutions(db)
        heal_institution_admin_password_flags(db)
        for inst in db.query(Institution).all():
            ensure_institution_subscription(db, inst.id)
        db.commit()
        process_subscription_reminders_and_expiry(db)
        evaluate_all_institution_trials(db)
        from app.services.template_generation_service import (
            mark_interrupted_template_jobs,
        )

        mark_interrupted_template_jobs(db)
        from app.services.batch_service import maintain_batches_on_startup

        maintain_batches_on_startup(db)

        from app.services.document_expiry import expire_due_documents

        expire_due_documents(db)  # catch up on anything that expired while the server was down

        # SECURITY (T02): _backfill_stamped_pdf_hashes has been intentionally removed
        # from this startup block. That function read the current bytes from object
        # storage and wrote their SHA-256 as the official canonical hash — meaning a
        # replaced file between issuance and restart would be permanently promoted as
        # verified. File hashes MUST be written only at signing time by the credential
        # issuance pipeline. To run a one-time hash backfill for genuinely trustworthy
        # legacy records, invoke _backfill_stamped_pdf_hashes(db) manually under
        # supervision after verifying storage integrity out-of-band.

    except Exception as e:
        import logging
        logging.getLogger(__name__).error("Startup database initialization/healing failed: %s", e)
        db.rollback()
        if settings.ENV.lower() == "production":
            raise
    finally:
        db.close()

    # Start the background scheduler AFTER the DB is ready and seeded.
    # The scheduler flushes the email outbox (30 s), evaluates trials (1 h),
    # and runs subscription maintenance (6 h).
    from app.services.scheduler import start_scheduler, stop_scheduler
    start_scheduler()

    yield

    # Graceful shutdown — wait for running jobs to complete before exit.
    stop_scheduler()




# The interactive API documentation lists every endpoint and field, which is useful to developers and just as useful to an
# attacker. It is available while developing and switched off in production.
_serve_api_docs = not (settings.ENV and settings.ENV.lower() == "production")
app = FastAPI(
    title=settings.APP_NAME,
    lifespan=lifespan,
    docs_url="/docs" if _serve_api_docs else None,
    redoc_url="/redoc" if _serve_api_docs else None,
    openapi_url="/openapi.json" if _serve_api_docs else None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=(
        None
        if not _is_development_env()
        else r"https?://(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?"
    ),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["*"],
    # SESSION ROUTING (A03): Expose X-Session-Type so browser JS can read it after
    # student OTP login and route token refresh correctly (OTP re-auth vs staff /refresh).
    expose_headers=["X-Session-Type", "X-Request-ID"],
)

app.middleware("http")(attach_request_id)
app.middleware("http")(validate_csrf)
app.middleware("http")(add_security_headers)

from fastapi.responses import JSONResponse

MAX_UPLOAD_SIZE = 50 * 1024 * 1024

@app.middleware("http")
async def limit_upload_size(request: Request, call_next):
    """
    V03 / Q26 — Request body size limits and bounded streaming
    Prevent unbounded memory consumption from malicious payloads.
    Maximum size is 50MB. Validates Content-Length syntax and counts streamed bytes.
    """
    from app.core.responses import error_response

    content_length_header = request.headers.get("content-length")
    if content_length_header is not None:
        try:
            cl = int(content_length_header)

            if cl < 0:
                return JSONResponse(status_code=400, content=error_response("Invalid Content-Length header.", "BAD_REQUEST"))
            if cl > MAX_UPLOAD_SIZE:
                return JSONResponse(
                    status_code=413, 
                    content=error_response(f"Payload too large. Maximum size is {MAX_UPLOAD_SIZE // (1024 * 1024)}MB.", "PAYLOAD_TOO_LARGE")
                )
        except (ValueError, TypeError):
            return JSONResponse(status_code=400, content=error_response("Invalid Content-Length header.", "BAD_REQUEST"))

    # Stream byte counter to bound chunked / streaming uploads
    total_bytes = 0
    receive = request.receive

    async def bounded_receive():
        nonlocal total_bytes
        message = await receive()
        if message.get("type") == "http.request":
            body = message.get("body", b"")
            total_bytes += len(body)
            if total_bytes > MAX_UPLOAD_SIZE:
                raise HTTPException(
                    status_code=413,
                    detail=f"Payload too large. Maximum size is {MAX_UPLOAD_SIZE // (1024 * 1024)}MB.",
                )
        return message

    request._receive = bounded_receive
    return await call_next(request)
app.add_exception_handler(HTTPException, http_exception_handler)
app.add_exception_handler(DataError, data_error_handler)
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(Exception, unhandled_exception_handler)
app.include_router(api_router, prefix=settings.API_PREFIX)
app.mount("/assets/qr", StaticFiles(directory=settings.QR_DIR), name="qr-assets")
app.mount("/assets/logos", StaticFiles(directory=settings.LOGO_DIR), name="logo-assets")
# NOTE: stamped PDFs are served only via the authenticated /documents/{id}/download endpoint
# No open static mount for stamped PDFs — prevents unauthenticated file access


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "app": settings.APP_NAME}


@app.get("/health/detailed")
@app.get("/health/ready")
@app.get("/ready")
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
    if settings.MINIO_ENDPOINT:
        # Really talk to the object store (write, read back, delete a tiny file), so a wrong endpoint, key or
        # bucket shows up here at start-up instead of at the first upload.
        try:
            from app.services.storage import storage

            probe_key = "health/readiness-probe"
            store = storage()
            store.save(probe_key, b"ok")
            if store.read(probe_key) != b"ok":
                raise RuntimeError("the object store returned different data than was written")
            store.delete(probe_key)
            checks["object_store"] = "ok"
        except Exception:
            import logging; logging.getLogger(__name__).exception("Object store readiness check failed")
            checks["object_store"] = "error"
    else:
        checks["object_store"] = "not_configured"
    if settings.REDIS_URL:
        try:
            import redis as redis_lib
            r = redis_lib.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5, socket_timeout=0.5)
            r.ping()
            checks["redis"] = "ok"
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            checks["redis"] = "error"
    else:
        checks["redis"] = "not_configured"
    status = "ok" if all(value in {"ok", "not_configured"} for value in checks.values()) else "degraded"
    from fastapi import Response

    payload = {
        "status": status,
        "checks": checks,
        "app": settings.APP_NAME,
    }
    return Response(
        content=json.dumps(payload),
        media_type="application/json",
        status_code=200 if status == "ok" else 503,
    )
