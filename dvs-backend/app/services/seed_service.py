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


def seed_demo_data(db: Session) -> None:
    """
    Seed initial institutions, demo users, sample students, and a signed diploma for development.
    Only executed in development/demo environments.
    """
    if settings.ENV.lower() == "production":
        logger.warning("seed_demo_data invoked in production — refusing to execute.")
        return

    try:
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
            db.flush()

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
        ensure_institution_signing_keys(db, rtb)
        db.flush()

        # 2. Check or create the admin user
        admin_user = db.query(User).filter(User.email == "admin@rtb.gov.rw").first()
        if not admin_user:
            _demo_pw = getattr(settings, "SEED_DEMO_PASSWORD", None) or secrets.token_urlsafe(16)
            admin_user = User(
                email="admin@rtb.gov.rw",
                password_hash=hash_password(_demo_pw),
                role=UserRole.institution_admin,
                institution_id=rtb.id,
                is_active=True,
            )
            db.add(admin_user)
            db.flush()
            logger.info("Demo admin created: admin@rtb.gov.rw — password logged once only: %s", _demo_pw)

        if admin_user.password_changed_at is None:
            admin_user.password_changed_at = datetime.now(timezone.utc).replace(tzinfo=None)

        # 3. Check or create the registrar user
        registrar_user = db.query(User).filter(User.email == "registrar@rtb.gov.rw").first()
        if not registrar_user:
            _reg_pw = getattr(settings, "SEED_DEMO_PASSWORD", None) or secrets.token_urlsafe(16)
            registrar_user = User(
                email="registrar@rtb.gov.rw",
                password_hash=hash_password(_reg_pw),
                role=UserRole.registrar,
                institution_id=rtb.id,
                is_active=True,
            )
            db.add(registrar_user)
            db.flush()
            logger.info("Demo registrar created: registrar@rtb.gov.rw — password logged once only: %s", _reg_pw)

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
        doc = db.query(Document).filter(Document.public_document_id == "RTB-DIP-2026-000001").first()

        file_empty_or_missing = True
        try:
            if storage().exists("stamped/RTB-DIP-2026-000001.pdf"):
                content = storage().read("stamped/RTB-DIP-2026-000001.pdf")
                if len(content) > 100:
                    file_empty_or_missing = False
        except Exception as e:
            import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
            pass

        if not doc or file_empty_or_missing:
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
                document_type="DIP",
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
                    document_type="DIP",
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
            except Exception as e:
                import logging; logging.getLogger(__name__).exception("Unhandled exception: %s", e)
                pass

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
                    metadata={"institution_id": str(rtb.id), "status": "active", "demo_seed": True, **fingerprint},
                )

        db.commit()
        invalidate_public_institutions()
        logger.debug("Demo seed check completed (RTB sample data).")
    except Exception as e:
        db.rollback()
        logger.error(f"Error seeding demo data: {e}")
        if settings.ENV.lower() == "production":
            raise
