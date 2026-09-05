"""
Regression test for the Workspace endpoint.
"""
import pytest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from app.api import deps as deps_module
from app.api.v1.endpoints import students as student_endpoints
from app.models.enums import UserRole
from tests.test_student_flows import _make_actor, _make_student, _make_record

@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()

def test_student_workspace_endpoint(client):
    actor = _make_actor(role=UserRole.institution_admin)
    student = _make_student(actor.institution_id)
    record = _make_record(student.id)
    student.academic_records = [record]
    
    q = MagicMock()
    q.filter.return_value = q
    q.first.return_value = student
    q.order_by.return_value = q
    q.all.return_value = [] # no documents
    
    db = MagicMock()
    db.query.return_value = q

    def mock_db():
        yield db

    app.dependency_overrides[deps_module.get_current_user] = lambda: actor
    app.dependency_overrides[student_endpoints.get_db] = mock_db

    response = client.get(f"/api/v1/students/{student.id}/workspace")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["success"] is True
    
    data = body["data"]
    assert data["profile"]["student_number"] == "22001234"
    assert len(data["academic_records"]) == 1
    assert data["academic_records"][0]["course_name"] == "Database Systems"
    assert len(data["issued_documents"]) == 0

