from sqlalchemy import create_engine, JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import sessionmaker, DeclarativeBase
import logging

from app.core.config import settings

logger = logging.getLogger("dvs.database")


class Base(DeclarativeBase):
    pass


# Dynamic JSON type that uses JSONB on PostgreSQL and JSON on other databases
JSONB_Type = JSON().with_variant(JSONB, "postgresql")

db_url = settings.DATABASE_URL
engine_kwargs = {
    "pool_pre_ping": True,
    "pool_recycle": 1800,
}

# SQLite does not support pool_size and max_overflow parameters
if not db_url.startswith("sqlite"):
    engine_kwargs["pool_size"] = settings.DB_POOL_SIZE
    engine_kwargs["max_overflow"] = settings.DB_MAX_OVERFLOW
    engine_kwargs["pool_timeout"] = settings.DB_POOL_TIMEOUT

try:
    # Try to connect to primary database
    engine = create_engine(db_url, **engine_kwargs)
    # Perform a quick connection test to trigger error early if offline
    with engine.connect() as conn:
        pass
    logger.debug("Connected to primary database.")
except Exception as e:
    if settings.ENV.lower() == "production":
        logger.error("Primary database connection failed in production: %s", e)
        raise RuntimeError(
            "Database connection failed. Refusing to start with a silent SQLite fallback "
            "in production. Fix DATABASE_URL / database availability and retry."
        ) from e

    fallback_url = "sqlite:///dvs_fallback.db"
    logger.warning(
        f"Primary database connection failed. Falling back to local SQLite: {fallback_url}. "
        f"Error: {e}"
    )
    # Create a database-agnostic SQLite engine
    engine = create_engine(fallback_url, connect_args={"check_same_thread": False})
    
    # Enable Write-Ahead Logging (WAL) for SQLite to avoid thread locking in dev/demo
    try:
        with engine.connect() as conn:
            conn.execute("PRAGMA journal_mode=WAL;")
    except Exception:
        pass
        
def ensure_db_schema_columns(bind_engine) -> None:
    """Safely auto-add missing table columns on PostgreSQL or SQLite without losing existing data."""
    try:
        from sqlalchemy import inspect, text
        inspector = inspect(bind_engine)
        if "institutions" not in inspector.get_table_names():
            return

        columns = {col["name"]: col for col in inspector.get_columns("institutions")}
        is_postgres = bind_engine.dialect.name == "postgresql"

        missing_cols = [
            ("trial_start_date", "TIMESTAMP WITH TIME ZONE" if is_postgres else "DATETIME"),
            ("trial_end_date", "TIMESTAMP WITH TIME ZONE" if is_postgres else "DATETIME"),
            ("trial_doc_quota", "INTEGER DEFAULT 150"),
            ("docs_issued_count", "INTEGER DEFAULT 0"),
            ("selected_tier", "VARCHAR(50) DEFAULT 'institutional'"),
            ("billing_status", "VARCHAR(50) DEFAULT 'trial'"),
            ("paid_status", "VARCHAR(50) DEFAULT 'unpaid'"),
            ("payment_method", "VARCHAR(50)"),
            ("momo_transaction_reference", "VARCHAR(100)"),
            ("last_payment_date", "TIMESTAMP WITH TIME ZONE" if is_postgres else "DATETIME"),
            ("trial_paused", "BOOLEAN DEFAULT FALSE"),
            ("payment_claim_reference", "VARCHAR(100)"),
            ("payment_claim_payer_name", "VARCHAR(200)"),
            ("payment_claim_note", "TEXT"),
            ("payment_claim_submitted_at", "TIMESTAMP WITH TIME ZONE" if is_postgres else "DATETIME"),
            ("payment_confirmed_by_id", "UUID" if is_postgres else "VARCHAR(36)"),
            ("payment_confirmed_at", "TIMESTAMP WITH TIME ZONE" if is_postgres else "DATETIME"),
            ("payment_rejection_reason", "TEXT"),
            ("reg_num_verified", "BOOLEAN DEFAULT FALSE"),
            ("phone_independently_verified", "BOOLEAN DEFAULT FALSE"),
            ("web_presence_verified", "BOOLEAN DEFAULT FALSE"),
            ("email_domain_verified", "BOOLEAN DEFAULT FALSE"),
            ("verification_notes", "TEXT"),
            ("more_info_request_note", "TEXT"),
            ("registration_number", "VARCHAR(100)"),
            ("phone_number", "VARCHAR(50)"),
            ("physical_address", "VARCHAR(255)"),
            ("applicant_name", "VARCHAR(150)"),
            ("applicant_role", "VARCHAR(100)"),
        ]

        with bind_engine.connect() as conn:
            for col_name, col_type in missing_cols:
                if col_name not in columns:
                    try:
                        conn.execute(text(f"ALTER TABLE institutions ADD COLUMN {col_name} {col_type};"))
                        conn.commit()
                        logger.info(f"Added missing database column 'institutions.{col_name}'")
                    except Exception as col_err:
                        logger.warning(f"Could not add column 'institutions.{col_name}': {col_err}")
    except Exception as exc:
        logger.warning("Database column schema auto-sync warning: %s", exc)


# Auto-generate tables and sync missing columns
try:
    Base.metadata.create_all(bind=engine)
    ensure_db_schema_columns(engine)
except Exception as e:
    logger.warning("Database startup table/column sync warning: %s", e)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

