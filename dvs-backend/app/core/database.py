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
        
    # Auto-generate tables on SQLite fallback
    Base.metadata.create_all(bind=engine)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

