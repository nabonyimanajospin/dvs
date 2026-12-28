"""A genuine document is found when its number is typed in small letters (real PostgreSQL, real signing, over HTTP)."""
import pytest

from app.models.enums import DocumentStatus
from app.models.logs import VerificationLog
from app.services.verification_service import resolve_typed_document_id
from tests.test_public_details_are_masked import EMAIL, client  # noqa: F401  (fixture)
from tests.test_signed_record_integrity import _issue, files, world  # noqa: F401  (fixtures)


def _check(client, number):  # noqa: F811
    response = client.get(f"/api/v1/verification/{number}?via=id")
    assert response.status_code == 200
    return response.json()["data"]


@pytest.mark.parametrize("typed", [str.lower, str.title, str.upper])
def test_a_genuine_document_is_found_however_its_letters_are_typed(client, world, files, typed):  # noqa: F811
    doc = _issue(world, files)
    data = _check(client, typed(doc.public_document_id))
    assert data["status"] == "VERIFIED"
    assert data["public_document_id"] == doc.public_document_id  # the page uses the registered number from here on
    assert "Aline" not in str(data)  # still masked
    log = world["db"].query(VerificationLog).order_by(VerificationLog.checked_at.desc()).first()
    assert (log.public_document_id, log.outcome) == (doc.public_document_id, "VERIFIED")


def test_a_withdrawn_document_typed_in_small_letters_is_not_called_unknown(client, world, files):  # noqa: F811
    doc = _issue(world, files)
    doc.status = DocumentStatus.revoked
    world["db"].commit()
    assert _check(client, doc.public_document_id.lower())["status"] == "REVOKED"


def test_a_document_waiting_for_approval_is_not_revealed(client, world, files):  # noqa: F811
    doc = _issue(world, files)
    doc.status = DocumentStatus.pending_approval
    world["db"].commit()
    typed = doc.public_document_id.lower()
    waiting, unknown = _check(client, typed), _check(client, "zzz-deg-2026-000000")
    assert waiting["status"] == unknown["status"] == "NOT_FOUND"
    assert waiting["public_document_id"] == typed  # answered in capitals, it would show that the document exists
    assert waiting["reason"] == unknown["reason"]


def test_an_exact_match_wins_so_an_institutions_own_small_letters_keep_working(world, files):  # noqa: F811
    db = world["db"]
    capitals, own = _issue(world, files), _issue(world, files)
    own.public_document_id = capitals.public_document_id.lower()
    db.flush()
    assert resolve_typed_document_id(db, own.public_document_id) == own.public_document_id
    assert resolve_typed_document_id(db, capitals.public_document_id) == capitals.public_document_id


def test_a_wrong_number_and_junk_stay_as_typed(world):  # noqa: F811
    for typed in ("aaa-deg-2026-000000", "abc\x00def", "a" * 5000, ""):
        assert resolve_typed_document_id(world["db"], typed) == typed
