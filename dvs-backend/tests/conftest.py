"""
Shared pytest configuration.

Session-scoped patches ensure that importing app modules doesn't require a
live PostgreSQL connection. The existing API tests use FastAPI TestClient with
dependency overrides, so this doesn't affect them.
"""
from pathlib import Path
import sys
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pytest

@pytest.fixture(autouse=True)
def _mock_smtp_and_pdfs(monkeypatch):
    """
    Globally disable real SMTP connections during tests.
    Globally mock PDF validation to accept the dummy %PDF bytes used in tests.
    """
    from app.core.config import settings
    monkeypatch.setattr(settings, "SMTP_HOST", "")
    monkeypatch.setattr(settings, "SMTP_USER", "")
    
    import app.services.upload_validation
    monkeypatch.setattr(app.services.upload_validation, "validate_pdf_content", MagicMock())
    try:
        import app.services.document_service
        monkeypatch.setattr(app.services.document_service, "validate_pdf_content", MagicMock(), raising=False)
    except Exception:
        pass
    try:
        import app.services.bulk_document_service
        monkeypatch.setattr(app.services.bulk_document_service, "validate_pdf_content", MagicMock(), raising=False)
    except Exception:
        pass
    try:
        import app.api.v1.endpoints.verification
        monkeypatch.setattr(app.api.v1.endpoints.verification, "validate_pdf_content", MagicMock(), raising=False)
    except Exception:
        pass

# ── Prevent real DB connection on import ──────────────────────────────────────
# app.core.database calls create_engine() at module level.  Our service-layer
# tests don't need a live DB, so we patch create_engine before any app import
# so conftest itself can load cleanly.
import sys as _sys
_mock_psycopg = MagicMock()
_sys.modules.setdefault("psycopg", _mock_psycopg)
_sys.modules.setdefault("psycopg.rows", _mock_psycopg)

import sqlalchemy  # noqa: E402 — must come after the mock injection
_real_create_engine = sqlalchemy.create_engine

def _patched_create_engine(url, **kwargs):
    """Return a mock engine when called with the test/default Postgres URL."""
    if "psycopg" in str(url) or "postgresql" in str(url):
        return MagicMock()
    return _real_create_engine(url, **kwargs)

sqlalchemy.create_engine = _patched_create_engine
# Also patch the symbol inside the module that has already been imported
try:
    import sqlalchemy.engine.create as _ec
    _ec.create_engine = _patched_create_engine
except Exception:
    pass


def make_login_db(user):
    """Minimal DB stub for auth login tests (supports refresh session persistence)."""

    class FakeQuery:
        def __init__(self, user_obj, joined=False):
            self.user_obj = user_obj
            self.joined = joined

        def outerjoin(self, *_args, **_kwargs):
            return FakeQuery(self.user_obj, joined=True)

        def filter(self, *_args, **_kwargs):
            return self

        def order_by(self, *_args, **_kwargs):
            # Login now appends an audit row; the audit chain looks up the previous
            # row via query(AuditLog).order_by(...).first() (None here => chain start).
            return self

        def first(self):
            return (self.user_obj, None) if self.joined else None

    class FakeDB:
        def __init__(self, user_obj):
            self.user_obj = user_obj

        def query(self, *_args, **_kwargs):
            return FakeQuery(self.user_obj)

        def add(self, _obj):
            return None

        def commit(self):
            return None

    return FakeDB(user)


@pytest.fixture
def db():
    """Database session fixture: uses PostgreSQL when DATABASE_URL is provided."""
    import os
    from sqlalchemy import create_engine as _create_engine
    from sqlalchemy.orm import Session as _Session
    from app.core.database import Base

    db_url = os.getenv("TEST_DATABASE_URL") or os.getenv("DATABASE_URL")
    if not db_url or "postgresql" not in db_url:
        pytest.skip("Set DATABASE_URL to a valid PostgreSQL connection string to run database tests")

    engine = _create_engine(db_url, pool_pre_ping=True)
    Base.metadata.create_all(engine)
    with _Session(engine) as session:
        yield session

