"""A typed % or _ in a search box means that exact character, not "anything"."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.api import deps
from app.main import app
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.user import User
from app.services.search_text import LIKE_ESCAPE, like_contains

NOW = datetime.now(timezone.utc).replace(tzinfo=None)


def test_like_contains_escapes_wildcards_and_the_escape_character():
    assert like_contains("abc") == "%abc%"
    assert like_contains("  abc  ") == "%abc%"
    assert like_contains("100%") == "%100" + LIKE_ESCAPE + "%%"
    assert like_contains("a_b") == "%a" + LIKE_ESCAPE + "_b%"
    assert like_contains("a\\b") == "%a" + LIKE_ESCAPE * 2 + "b%"


@pytest.fixture
def institution_with_students(db):
    inst = Institution(
        name="Search University", code=f"SW{uuid.uuid4().hex[:4].upper()}", official_email="sw@search.test",
        status=InstitutionStatus.approved, terms_agreed_at=NOW,
    )
    db.add(inst)
    db.flush()
    admin = User(email=f"sw-{uuid.uuid4().hex[:6]}@search.test", password_hash="x", role=UserRole.institution_admin,
                 institution_id=inst.id, password_changed_at=NOW)
    db.add(admin)
    db.flush()
    db.add_all([
        Student(institution_id=inst.id, student_number="S-1", full_name="Alice 100% Smith", created_by=admin.id),
        Student(institution_id=inst.id, student_number="S-2", full_name="Bob Jones", created_by=admin.id),
        Student(institution_id=inst.id, student_number="S_3", full_name="Carol Under_score", created_by=admin.id),
        Student(institution_id=inst.id, student_number="SX3", full_name="Dave Plain", created_by=admin.id),
    ])
    db.flush()
    app.dependency_overrides[deps.get_db] = lambda: db
    app.dependency_overrides[deps.get_current_user] = lambda: admin
    try:
        yield
    finally:
        app.dependency_overrides.clear()


def _names(path: str, **params) -> set[str]:
    response = TestClient(app, raise_server_exceptions=False).get(f"/api/v1{path}", params=params)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    rows = data["students"] if "students" in data else data.get("items", data)
    return {row["full_name"] for row in rows}


def test_global_search_matches_a_typed_percent_literally(institution_with_students):
    assert _names("/search", q="%") == {"Alice 100% Smith"}


def test_global_search_matches_a_typed_underscore_literally(institution_with_students):
    assert _names("/search", q="_") == {"Carol Under_score"}


def test_student_list_search_matches_wildcards_literally(institution_with_students):
    assert _names("/students", search="%") == {"Alice 100% Smith"}
    assert _names("/students", search="S_3") == {"Carol Under_score"}  # not SX3


def test_normal_searches_still_work(institution_with_students):
    assert _names("/students", search="bob") == {"Bob Jones"}
    assert _names("/search", q="plain") == {"Dave Plain"}
