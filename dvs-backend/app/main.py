import json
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
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.v1.router import api_router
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
from app.models.institution import Institution

Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.QR_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.LOGO_DIR).mkdir(parents=True, exist_ok=True)
Path(settings.STAMPED_DIR).mkdir(parents=True, exist_ok=True)


def _seed_super_admin() -> None:
    db: Session = SessionLocal()
    try:
        row = db.query(User).filter(User.email == settings.SUPER_ADMIN_EMAIL.lower()).first()
        if row:
            # Only overwrite password when explicitly forced (e.g. recovery).
            force = str(getattr(settings, "FORCE_SUPER_ADMIN_PASSWORD_RESET", False)).lower() in {
                "1",
                "true",
                "yes",
            }
            if force:
                from datetime import datetime, timezone
                from app.services.refresh_session_service import revoke_user_sessions
                row.password_hash = hash_password(settings.SUPER_ADMIN_PASSWORD)
                row.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)
                # Commits password, invalidation timestamp and refresh revocations together.
                revoke_user_sessions(db, row.id)
            return
        admin = User(
            email=settings.SUPER_ADMIN_EMAIL.lower(),
            password_hash=hash_password(settings.SUPER_ADMIN_PASSWORD),
            role=UserRole.super_admin,
            institution_id=None,
            is_active=True,
        )
        db.add(admin)
        db.commit()
    except Exception:
        db.rollback()
        if settings.ENV.lower() == "production":
            raise
    finally:
        db.close()


def _seed_demo_data() -> None:
    db: Session = SessionLocal()
    try:
        import uuid
        from datetime import datetime, timezone
        from app.models.institution import Institution, InstitutionStatus
        from app.models.student import Student
        from app.models.document import Document
        from app.models.enums import DocumentStatus
        from app.core.security import hash_password
        import logging

        logger = logging.getLogger("dvs.seed")

        # 1. Check or create demo approved institutions
        rtb = db.query(Institution).filter(Institution.code == "RTB").first()
        if not rtb:
            rtb = Institution(
                name="Rwanda TVET Board",
                code="RTB",
                official_email="admin@rtb.gov.rw",
                status=InstitutionStatus.approved,
                has_students=True,
                has_courses=True,
                has_grades=True,
                holder_label="Student",
                default_evidence_type="full_transcript",
                website="https://www.rtb.gov.rw",
                logo_url="https://www.rtb.gov.rw/typo3conf/ext/rtb/Resources/Public/Images/logo.png",
                allow_public_pdf=True,
            )
            db.add(rtb)
            db.flush() # get rtb.id

        if not rtb.terms_agreed_at:
            rtb.terms_agreed_at = datetime.now(timezone.utc).replace(tzinfo=None)

        # Additional approved demo institutions
        ur = db.query(Institution).filter(Institution.code == "UR").first()
        if not ur:
            ur = Institution(
                name="University of Rwanda",
                code="UR",
                official_email="info@ur.ac.rw",
                status=InstitutionStatus.approved,
                has_students=True,
                has_courses=True,
                has_grades=True,
                holder_label="Student",
                default_evidence_type="full_transcript",
                website="https://ur.ac.rw",
                logo_url=None,
                allow_public_pdf=True,
            )
            db.add(ur)

        cmua = db.query(Institution).filter(Institution.code == "CMUA").first()
        if not cmua:
            cmua = Institution(
                name="Carnegie Mellon University Africa",
                code="CMUA",
                official_email="africa-info@andrew.cmu.edu",
                status=InstitutionStatus.approved,
                has_students=True,
                has_courses=True,
                has_grades=False,
                holder_label="Student",
                default_evidence_type="completion",
                website="https://www.africa.engineering.cmu.edu",
                logo_url=None,
                allow_public_pdf=True,
            )
            db.add(cmua)

        alu = db.query(Institution).filter(Institution.code == "ALU").first()
        if not alu:
            alu = Institution(
                name="African Leadership University",
                code="ALU",
                official_email="info@alueducation.com",
                status=InstitutionStatus.approved,
                has_students=True,
                has_courses=True,
                has_grades=False,
                holder_label="Student",
                default_evidence_type="completion",
                website="https://www.alueducation.com",
                logo_url=None,
                allow_public_pdf=True,
            )
            db.add(alu)

        db.flush()

        # Generate Ed25519 signing keys for RTB if not present
        from app.services.signing import ensure_institution_signing_keys, sign_document_for_institution
        ensure_institution_signing_keys(db, rtb)
        db.flush()

        # 2. Check or create the admin user
        admin_user = db.query(User).filter(User.email == "admin@rtb.gov.rw").first()
        if not admin_user:
            admin_user = User(
                email="admin@rtb.gov.rw",
                password_hash=hash_password("Password123"),
                role=UserRole.institution_admin,
                institution_id=rtb.id,
                is_active=True,
            )
            db.add(admin_user)
            db.flush()

        if admin_user.password_changed_at is None:
            admin_user.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)

        # 3. Check or create the registrar user
        registrar_user = db.query(User).filter(User.email == "registrar@rtb.gov.rw").first()
        if not registrar_user:
            registrar_user = User(
                email="registrar@rtb.gov.rw",
                password_hash=hash_password("Password123"),
                role=UserRole.registrar,
                institution_id=rtb.id,
                is_active=True,
            )
            db.add(registrar_user)
            db.flush()

        if registrar_user.password_changed_at is None:
            registrar_user.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)

        # 4. Check or create Jospin as a student
        jospin = db.query(Student).filter(Student.student_number == "2026-RTB-001", Student.institution_id == rtb.id).first()
        if not jospin:
            jospin = Student(
                institution_id=rtb.id,
                student_number="2026-RTB-001",
                full_name="Jospin Nabonyimana",
                email="jospin.n@rtb.gov.rw",
                program="Advanced Diploma in Software Development",
                department="Information Technology",
                level="Undergraduate",
                enrollment_year=2023,
                graduation_year=2026,
                created_by=admin_user.id,
            )
            db.add(jospin)
            db.flush()

        # 5. Check or create Jospin's diploma document
        from app.services.storage import storage
        doc = db.query(Document).filter(Document.public_document_id == "RTB-DIP-2026-000001").first()
        
        file_empty_or_missing = True
        try:
            if storage().exists("stamped/RTB-DIP-2026-000001.pdf"):
                content = storage().read("stamped/RTB-DIP-2026-000001.pdf")
                if len(content) > 100:
                    file_empty_or_missing = False
        except Exception:
            pass

        if not doc or file_empty_or_missing:
            from app.services.evidence_metadata import metadata_canonical_hash
            import io
            import hashlib
            from reportlab.pdfgen import canvas
            from app.services.pdf_embed import embed_qr_in_pdf
            from app.services.document_service import generate_qr_bytes

            doc_metadata = {
                "courses": [
                    {"code": "SD301", "name": "Advanced Python & FastAPI Development", "credits": 4, "grade": "A", "score": 92.5},
                    {"code": "SD302", "name": "Next.js & Frontend Architectures", "credits": 4, "grade": "A", "score": 95.0},
                    {"code": "SD303", "name": "Database Systems & Cache Hardening", "credits": 3, "grade": "A", "score": 90.0},
                    {"code": "SD304", "name": "Software Quality Assurance & Testing", "credits": 3, "grade": "B+", "score": 88.0},
                ],
                "gpa": 3.92,
                "total_credits": 14,
            }
            
            # Generate real ReportLab PDF and stamp it
            pdf_buf = io.BytesIO()
            c = canvas.Canvas(pdf_buf)
            c.setFont("Helvetica-Bold", 16)
            c.drawString(100, 700, "RWANDA TVET BOARD")
            c.setFont("Helvetica", 12)
            c.drawString(100, 660, "DIPLOMA IN SOFTWARE DEVELOPMENT")
            c.drawString(100, 620, "Holder Name: Jospin Nabonyimana")
            c.drawString(100, 580, "Document ID: RTB-DIP-2026-000001")
            c.drawString(100, 540, "Issue Year: 2026")
            c.save()
            pdf_bytes = pdf_buf.getvalue()

            verify_url = f"{settings.VERIFY_BASE_URL}/RTB-DIP-2026-000001"
            qr_bytes = generate_qr_bytes(verify_url)
            stamped_bytes = embed_qr_in_pdf(pdf_bytes, qr_bytes, "RTB-DIP-2026-000001")
            
            file_hash = hashlib.sha256(stamped_bytes).hexdigest()
            meta_hash = metadata_canonical_hash(doc_metadata)
            
            signature = sign_document_for_institution(
                db=db,
                institution=rtb,
                public_document_id="RTB-DIP-2026-000001",
                holder_name="Jospin Nabonyimana",
                document_type="diploma",
                department="Information Technology",
                issue_year=2026,
                file_sha256=file_hash,
                metadata_hash=meta_hash,
            )

            if doc:
                doc.file_sha256 = file_hash
                doc.stamped_file_sha256 = file_hash
                doc.signature = signature
            else:
                doc = Document(
                    public_document_id="RTB-DIP-2026-000001",
                    institution_id=rtb.id,
                    holder_name="Jospin Nabonyimana",
                    document_type="diploma",
                    department="Information Technology",
                    issue_year=2026,
                    grade_class="First Class Distinction",
                    evidence_type="full_transcript",
                    document_metadata=doc_metadata,
                    status=DocumentStatus.active,
                    qr_code_path="/assets/stamped/RTB-DIP-2026-000001.png",
                    file_object_key="stamped/RTB-DIP-2026-000001.pdf",
                    file_sha256=file_hash,
                    stamped_pdf_key="stamped/RTB-DIP-2026-000001.pdf",
                    stamped_file_sha256=file_hash,
                    signature=signature,
                    created_by=admin_user.id,
                    student_id=jospin.id,
                )
                db.add(doc)
            
            try:
                storage().save("stamped/RTB-DIP-2026-000001.pdf", stamped_bytes)
            except Exception:
                pass
            
        db.commit()
        from app.services.stats_cache import invalidate_public_institutions
        invalidate_public_institutions()
        logger.debug("Demo seed check completed (RTB sample data).")
    except Exception as e:
        db.rollback()
        import logging
        logging.getLogger(__name__).error(f"Error seeding demo data: {e}")
    finally:
        db.close()


def _is_development_env() -> bool:
    return settings.ENV.lower() in {"development", "dev", "local", "test"}


@asynccontextmanager
async def lifespan(app: FastAPI):
    _seed_super_admin()
    if _is_development_env() and settings.SEED_DEMO_DATA:
        _seed_demo_data()

    # Run self-healing and subscription seeding tasks on startup
    db: Session = SessionLocal()
    try:
        from app.services.admin_service import _ensure_admin_users_for_approved_institutions, heal_institution_admin_password_flags
        from app.services.billing_service import (
            seed_subscription_plans,
            ensure_institution_subscription,
            process_subscription_reminders_and_expiry,
        )
        from app.services.trial_service import seed_default_pricing_tiers, evaluate_all_institution_trials

        seed_subscription_plans(db)
        seed_default_pricing_tiers(db)
        _ensure_admin_users_for_approved_institutions(db)
        heal_institution_admin_password_flags(db)
        for inst in db.query(Institution).all():
            ensure_institution_subscription(db, inst.id)
        db.commit()
        process_subscription_reminders_and_expiry(db)
        evaluate_all_institution_trials(db)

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




app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)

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
    content_length_header = request.headers.get("content-length")
    if content_length_header is not None:
        try:
            cl = int(content_length_header)
            if cl < 0:
                return JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})
            if cl > MAX_UPLOAD_SIZE:
                return JSONResponse(
                    status_code=413, 
                    content={"detail": f"Payload too large. Maximum size is {MAX_UPLOAD_SIZE // (1024 * 1024)}MB."}
                )
        except (ValueError, TypeError):
            return JSONResponse(status_code=400, content={"detail": "Invalid Content-Length header."})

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
    if settings.REDIS_URL:
        try:
            import redis as redis_lib
            r = redis_lib.Redis.from_url(settings.REDIS_URL, socket_connect_timeout=0.5, socket_timeout=0.5)
            r.ping()
            checks["redis"] = "ok"
        except Exception:
            checks["redis"] = "error"
    else:
        checks["redis"] = "not_configured"
    status = "ok" if all(value in {"ok", "not_configured"} for value in checks.values()) else "degraded"
    from fastapi import Response

    payload = {"status": status, "checks": checks, "app": settings.APP_NAME}
    return Response(
        content=json.dumps(payload),
        media_type="application/json",
        status_code=200 if status == "ok" else 503,
    )
