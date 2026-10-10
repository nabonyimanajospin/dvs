"""Connections only: schema changes belong exclusively to Alembic migrations."""
from sqlalchemy import JSON, create_engine
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings


class Base(DeclarativeBase):
    pass

JSONB_Type = JSON().with_variant(JSONB, "postgresql")
engine_kwargs = {"pool_pre_ping": True, "pool_recycle": 1800}
if not settings.DATABASE_URL.startswith("sqlite"):
    engine_kwargs.update(pool_size=settings.DB_POOL_SIZE,
                         max_overflow=settings.DB_MAX_OVERFLOW,
                         pool_timeout=settings.DB_POOL_TIMEOUT)
if settings.DATABASE_URL.startswith("postgresql"):
    # Models store naive UTC timestamps. PostgreSQL must not convert aware UTC
    # values into the server's local timezone before persisting them.
    engine_kwargs["connect_args"] = {"options": "-c timezone=UTC"}

# Lazy connection: imports must not alter tables or silently switch databases.
engine = create_engine(settings.DATABASE_URL, **engine_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

import logging
import time

from sqlalchemy import event
from sqlalchemy.engine import Engine

slow_query_logger = logging.getLogger("dvs.slow_query")

@event.listens_for(Engine, "before_cursor_execute")
def _before_cursor_execute(conn, cursor, statement, parameters, context, execmany):
    context._query_start_time = time.time()

@event.listens_for(Engine, "after_cursor_execute")
def _after_cursor_execute(conn, cursor, statement, parameters, context, execmany):
    if hasattr(context, "_query_start_time"):
        duration_ms = (time.time() - context._query_start_time) * 1000
        if duration_ms > 200:  # Threshold: 200ms
            slow_query_logger.warning("SLOW QUERY (%.2f ms): %s", duration_ms, statement)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
