"""
Integration test fixtures.
Re-exports the `db` fixture from tests.conftest for integration test suite execution.
"""
from tests.conftest import _db_engine, db, _mock_smtp_and_pdfs  # noqa: F401
