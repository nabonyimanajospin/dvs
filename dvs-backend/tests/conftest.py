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
try:  # Prefer the real driver so the `db` fixture can open real connections.
    import psycopg  # noqa: F401
    import psycopg.rows  # noqa: F401
except ImportError:  # Driver not installed: DB-less tests still import the app.
    _mock_psycopg = MagicMock()
    _sys.modules.setdefault("psycopg", _mock_psycopg)
    _sys.modules.setdefault("psycopg.rows", _mock_psycopg)

import sqlalchemy  # noqa: E402 — must come after the mock injection
_real_create_engine = sqlalchemy.create_engine

def _patched_create_engine(url, **kwargs):
    """Return a mock engine when called with the test/default Postgres URL.

    Disabled when RUN_POSTGRES_TESTS=1: the `integration/` suite must use the real engine.
    """
    import os
    if os.environ.get("RUN_POSTGRES_TESTS") != "1" and ("psycopg" in str(url) or "postgresql" in str(url)):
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


def _test_database_url() -> str | None:
    """Return TEST_DATABASE_URL, or skip. Never falls back to DATABASE_URL.

    The database name must end in ``test`` so a misconfigured env can never point
    the suite (which creates tables) at a development or production database.
    """
    import os
    from sqlalchemy.engine import make_url

    url = os.getenv("TEST_DATABASE_URL")
    if not url or "postgresql" not in url:
        pytest.skip("Set TEST_DATABASE_URL to a PostgreSQL database whose name ends in 'test'")
    name = (make_url(url).database or "").lower()
    if not name.endswith("test"):
        pytest.fail(f"Refusing to run database tests against '{name}': the name must end in 'test'.")
    return url


@pytest.fixture(scope="session")
def _db_engine():
    """One real engine per run. Uses the unpatched ``create_engine`` captured above;
    the module-level mock exists only so importing the app needs no database."""
    from app.core.database import Base

    # UTC, as in app/core/database.py: otherwise times are saved in this computer's own timezone, and tests that ask
    # for "today" fail between midnight and 02:00 in Kigali.
    engine = _real_create_engine(_test_database_url(), pool_pre_ping=True, connect_args={"options": "-c timezone=UTC"})
    # The URL is guarded to a database whose name ends in "test", so rebuilding it is safe and
    # stops an old copy of the tables (missing a newer column) from breaking the run.
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield engine
    engine.dispose()


@pytest.fixture
def db(_db_engine):
    """Real PostgreSQL session. Each test runs in a transaction that is rolled back,
    so commits inside the code under test never leak between tests."""
    from sqlalchemy.orm import Session as _Session

    connection = _db_engine.connect()
    outer = connection.begin()
    session = _Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        outer.rollback()
        connection.close()

