import hashlib
import io
import logging
import secrets
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.document import Document
from app.models.enums import DocumentStatus, InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.logs import AuditLog
from app.models.student import Student
from app.models.user import User
from app.services.audit import write_audit_log
from app.services.document_register import issuance_metadata
from app.services.evidence_metadata import metadata_canonical_hash
from app.services.refresh_session_service import revoke_user_sessions
from app.services.signing import (
    ensure_institution_signing_keys,
    freeze_credential_snapshot,
    sign_document_for_institution,
)
from app.services.stats_cache import invalidate_public_institutions
from app.services.storage import storage

logger = logging.getLogger("dvs.seed")


def seed_super_admin(db: Session) -> None:
    """Ensure the system super admin user exists and is up to date."""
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
                row.password_hash = hash_password(settings.SUPER_ADMIN_PASSWORD)
                row.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)
                revoke_user_sessions(db, row.id)
                db.commit()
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
        logger.info("Super admin seeded successfully: %s", settings.SUPER_ADMIN_EMAIL)
    except Exception as e:
        db.rollback()
        logger.error("Failed to seed super admin: %s", e)
        if settings.ENV.lower() == "production":
            raise


# Everything below is invented. No name, code, address or logo belongs to a real institution or person.
DEMO_PASSWORD_NOTE = "password logged once only"
DEMO_DOCUMENT_ID = "DTC-DIP-2026-000001"
DEMO_HOLDER = "Aline Demo"
DEMO_GRADE = "First Class Distinction"
DEMO_INSTITUTIONS = (
    # code, name, email, grades shown, usual evidence, logo colour
    ("DTC", "Demo Technical College", "admin@dtc.example.com", True, "full_transcript", "#1d4ed8"),
    ("DUN", "Demo University", "info@dun.example.com", True, "full_transcript", "#0f766e"),
    ("DBS", "Demo Business School", "info@dbs.example.com", False, "completion", "#9a3412"),
    ("DHI", "Demo Health Institute", "info@dhi.example.com", False, "completion", "#6d28d9"),
)


def _write_demo_logo(inst: Institution, colour: str) -> None:
    """Draw a plain logo with the institution's initials, so the demo needs no internet and borrows nobody's logo."""
    from pathlib import Path

    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", (256, 256), colour)
    ImageDraw.Draw(image).text((128, 128), inst.code, fill="white", font=ImageFont.load_default(size=96), anchor="mm")
    folder = Path(settings.LOGO_DIR)
    folder.mkdir(parents=True, exist_ok=True)
    image.save(folder / f"{inst.id}.png")
    inst.logo_url = f"/assets/logos/{inst.id}.png"


def _demo_institution(db: Session, code: str, name: str, email: str, grades: bool, evidence: str, colour: str) -> Institution:
    inst = db.query(Institution).filter(Institution.code == code).first()
    if inst is None:
        inst = Institution(
            name=name,
            code=code,
            official_email=email,
            status=InstitutionStatus.approved,
            has_students=True,
            has_courses=True,
            has_grades=grades,
            holder_label="Student",
            default_evidence_type=evidence,
            allow_public_pdf=True,
        )
        db.add(inst)
        db.flush()
        _write_demo_logo(inst, colour)
    return inst


def _demo_user(db: Session, inst: Institution, email: str, role: UserRole) -> User:
    user = db.query(User).filter(User.email == email).first()
    if user is None:
        password = getattr(settings, "SEED_DEMO_PASSWORD", None) or secrets.token_urlsafe(16)
        user = User(email=email, password_hash=hash_password(password), role=role, institution_id=inst.id, is_active=True)
        db.add(user)
        db.flush()
        logger.info("Demo %s created: %s — %s: %s", role.value, email, DEMO_PASSWORD_NOTE, password)
    if user.password_changed_at is None:
        user.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)
    return user


def seed_demo_data(db: Session) -> None:
    """
    Add invented institutions, demo users, a sample student and a signed diploma, for development.
    Only for development, and only for a database that holds nothing but this demo data.
    """
    if settings.ENV.lower() == "production":
        logger.warning("seed_demo_data invoked in production — refusing to execute.")
        return

    try:
        # A database that already has other institutions (real ones, or an older version of this demo) is left as it is.
        demo_codes = [row[0] for row in DEMO_INSTITUTIONS]
        if db.query(Institution.id).filter(Institution.code.notin_(demo_codes)).first() is not None:
            logger.info("Demo data not added: this database already has institutions of its own.")
            return

        college = [_demo_institution(db, *row) for row in DEMO_INSTITUTIONS][0]
        if not college.terms_agreed_at:
            college.terms_agreed_at = datetime.now(timezone.utc).replace(tzinfo=None)
        ensure_institution_signing_keys(db, college)
        db.flush()

        admin_user = _demo_user(db, college, "admin@dtc.example.com", UserRole.institution_admin)
        _demo_user(db, college, "registrar@dtc.example.com", UserRole.registrar)

        holder = db.query(Student).filter(Student.student_number == "2026-DTC-001", Student.institution_id == college.id).first()
        if not holder:
            holder = Student(
                institution_id=college.id,
                student_number="2026-DTC-001",
                full_name=DEMO_HOLDER,
                email="aline.demo@example.com",
                program="Advanced Diploma in Software Development",
                department="Information Technology",
                level="Undergraduate",
                enrollment_year=2023,
                graduation_year=2026,
                created_by=admin_user.id,
            )
            db.add(holder)
            db.flush()

        doc = db.query(Document).filter(Document.public_document_id == DEMO_DOCUMENT_ID).first()

        # A document that already exists is never signed again or changed, even when its file is missing.
        if doc is None:
            from reportlab.pdfgen import canvas

            from app.services.document_service import generate_qr_bytes
            from app.services.pdf_embed import embed_qr_in_pdf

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
            c.drawString(100, 700, "DEMO TECHNICAL COLLEGE")
            c.setFont("Helvetica", 12)
            c.drawString(100, 660, "DIPLOMA IN SOFTWARE DEVELOPMENT")
            c.drawString(100, 620, f"Holder Name: {DEMO_HOLDER}")
            c.drawString(100, 580, f"Document ID: {DEMO_DOCUMENT_ID}")
            c.drawString(100, 540, "Issue Year: 2026")
            c.save()
            pdf_bytes = pdf_buf.getvalue()

            verify_url = f"{settings.VERIFY_BASE_URL}/{DEMO_DOCUMENT_ID}"
            qr_bytes = generate_qr_bytes(verify_url)
            stamped_bytes = embed_qr_in_pdf(pdf_bytes, qr_bytes, DEMO_DOCUMENT_ID)

            file_hash = hashlib.sha256(stamped_bytes).hexdigest()
            meta_hash = metadata_canonical_hash(doc_metadata)

            # Signed like every other document: the snapshot freezes all certified fields, so an edited grade shows TAMPERED.
            credential_snapshot = freeze_credential_snapshot(
                public_document_id=DEMO_DOCUMENT_ID,
                holder_name=DEMO_HOLDER,
                document_type="DIP",
                department="Information Technology",
                issue_year=2026,
                grade_class=DEMO_GRADE,
                evidence_type="full_transcript",
                expires_at=None,
                stamped_file_sha256=file_hash,
                file_sha256=file_hash,
                metadata_hash=meta_hash,
                institution_code=college.code,
            )
            signature = sign_document_for_institution(
                db=db,
                institution=college,
                public_document_id=DEMO_DOCUMENT_ID,
                holder_name=DEMO_HOLDER,
                document_type="DIP",
                department="Information Technology",
                issue_year=2026,
                file_sha256=file_hash,
                metadata_hash=meta_hash,
                credential_snapshot=credential_snapshot,
            )

            try:
                storage().save(f"stamped/{DEMO_DOCUMENT_ID}.pdf", stamped_bytes)
            except Exception as e:
                # Without its file the document is not added. The next start tries again.
                logger.exception("Could not save the demo document: %s", e)
            else:
                doc = Document(
                    public_document_id=DEMO_DOCUMENT_ID,
                    institution_id=college.id,
                    holder_name=DEMO_HOLDER,
                    document_type="DIP",
                    department="Information Technology",
                    issue_year=2026,
                    grade_class=DEMO_GRADE,
                    evidence_type="full_transcript",
                    document_metadata=doc_metadata,
                    status=DocumentStatus.active,
                    qr_code_path=f"/assets/stamped/{DEMO_DOCUMENT_ID}.png",
                    file_object_key=f"stamped/{DEMO_DOCUMENT_ID}.pdf",
                    file_sha256=file_hash,
                    stamped_pdf_key=f"stamped/{DEMO_DOCUMENT_ID}.pdf",
                    stamped_file_sha256=file_hash,
                    signature=signature,
                    credential_snapshot=credential_snapshot,
                    snapshot_version=2,
                    created_by=admin_user.id,
                    student_id=holder.id,
                )
                db.add(doc)

        # The daily register check expects every signed document to have a matching issuance entry in the audit trail.
        if doc is not None and doc.signature:
            fingerprint = issuance_metadata(doc.signature)
            recorded = db.query(AuditLog.id).filter(
                AuditLog.action == "document.create",
                AuditLog.target_id == doc.public_document_id,
                AuditLog.metadata_json.contains(fingerprint["signature_sha256"]),
            ).first()
            if recorded is None:
                write_audit_log(
                    db,
                    action="document.create",
                    target_type="document",
                    target_id=doc.public_document_id,
                    actor_user_id=admin_user.id,
                    actor_role=UserRole.institution_admin.value,
                    metadata={"institution_id": str(college.id), "status": "active", "demo_seed": True, **fingerprint},
                )

        db.commit()
        invalidate_public_institutions()
        logger.debug("Demo seed check completed (invented sample data).")
    except Exception as e:
        db.rollback()
        logger.error(f"Error seeding demo data: {e}")
        if settings.ENV.lower() == "production":
            raise
