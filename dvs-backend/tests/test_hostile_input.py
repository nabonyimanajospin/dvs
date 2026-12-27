"""Junk sent to public endpoints is answered cleanly: never a server error, never a log entry for nonsense (real PostgreSQL)."""
import asyncio

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import DataError

from app.core.database import get_db
from app.core.exceptions import data_error_handler
from app.main import app
from app.models.logs import VerificationLog
from app.services.verification_service import MAX_DOCUMENT_ID_LENGTH, is_plausible_document_id, verify_document_and_log


@pytest.fixture
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
    app.dependency_overrides.clear()


JUNK = ["A" * 5000, "A" * (MAX_DOCUMENT_ID_LENGTH + 1), "ABC\x00DEF", "line\nbreak", "tab\there", "\x1b[31mred", ""]


@pytest.mark.parametrize("junk", JUNK)
def test_an_implausible_id_is_not_plausible(junk):
    assert not is_plausible_document_id(junk)


def test_normal_and_custom_ids_are_plausible():
    for value in ("AUCA-DEG-2026-6F8C1F86D9DF", "RTB/CRT/2026/000123", "my custom id 7", "A" * MAX_DOCUMENT_ID_LENGTH):
        assert is_plausible_document_id(value)


@pytest.mark.parametrize("junk", JUNK[:-1])
def test_junk_ids_are_answered_not_found_without_touching_the_database(db, junk):
    before = db.query(VerificationLog).count()
    result = verify_document_and_log(db=db, public_document_id=junk, requester_ip="1.2.3.4", user_agent="test")
    assert result["status"] == "NOT_FOUND"
    assert len(result["public_document_id"]) <= MAX_DOCUMENT_ID_LENGTH and result["public_document_id"].isprintable()
    assert db.query(VerificationLog).count() == before  # no log entry for nonsense


def test_the_public_endpoint_survives_a_huge_id_and_a_nul_byte(client):
    for path in ("A" * 5000, "ABC%00DEF"):
        response = client.get(f"/api/v1/verification/{path}")
        assert response.status_code == 200, path[:20]
        assert response.json()["data"]["status"] == "NOT_FOUND"


def test_a_value_the_database_refuses_becomes_a_clean_400_not_a_server_error():
    class FakeRequest:
        state = type("S", (), {"request_id": "r1"})()
        method, client = "POST", type("C", (), {"host": "1.2.3.4"})()
        url = type("U", (), {"path": "/api/v1/anything"})()

    response = asyncio.run(data_error_handler(FakeRequest(), DataError("INSERT ...", {}, Exception("value too long for type character varying(80)"))))
    assert response.status_code == 400
    body = response.body.decode()
    assert "not acceptable" in body and "varying" not in body and "INSERT" not in body  # no database detail leaks


def test_a_nul_character_in_a_submitted_form_is_a_400_not_a_500(client):
    response = client.post("/api/v1/institutions/request", json={
        "name": "Bad\u0000College", "code": "BADNUL", "official_email": "bad-nul@example.org", "password": "Strong-Enough-1234",
        "institution_type": "University", "registration_number": "RN-1", "accreditation_body": "HEC", "phone_number": "+250788000111",
        "physical_address": "Kigali", "applicant_name": "A. Person",
    })
    assert response.status_code in (400, 422), response.status_code


def test_a_form_sent_where_json_is_expected_is_a_clear_refusal_not_a_server_error(client):
    """The raw body used to break the error answer itself. It must not be echoed back either."""
    answer = client.post("/api/v1/auth/login", content=b"\xff\xfepassword=hunter2", headers={"Content-Type": "application/octet-stream"})
    assert answer.status_code == 422
    assert "hunter2" not in answer.text


def test_a_document_pin_cannot_be_guessed_by_trying_many(client):
    path = "/api/v1/verification/ABC-CRT-2026-PINLIMIT0001/pin"
    answers = [client.post(path, json={"pin": f"{number:06d}"}).json()["data"]["status"] for number in range(7)]
    assert answers[:5] == ["NOT_FOUND"] * 5
    assert answers[5:] == ["RATE_LIMITED"] * 2
