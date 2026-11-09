"""Every stored time is UTC; the API marks it so ("...Z"), so a check made a moment ago never shows as hours old."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.core.responses import mark_utc
from app.main import app


def test_stored_times_get_the_utc_marker():
    assert mark_utc("2026-11-09T15:08:03.755667") == "2026-11-09T15:08:03.755667Z"
    assert mark_utc("2026-11-09T15:08:03") == "2026-11-09T15:08:03Z"
    assert mark_utc(datetime(2026, 11, 9, 15, 8, 3)) == "2026-11-09T15:08:03Z"


def test_everything_else_is_left_exactly_as_it_was():
    assert mark_utc("2026-11-09") == "2026-11-09"  # a date has no time to shift
    assert mark_utc("2026-11-09T15:08:03+00:00") == "2026-11-09T15:08:03+00:00"
    assert mark_utc("2026-11-09T15:08:03Z") == "2026-11-09T15:08:03Z"
    aware = datetime(2026, 11, 9, 17, 8, tzinfo=timezone(timedelta(hours=2)))
    assert mark_utc(aware) == "2026-11-09T17:08:00+02:00"
    assert mark_utc("Issued 2026-11-09T15:08 by hand") == "Issued 2026-11-09T15:08 by hand"
    assert mark_utc({"document_metadata": {"event_date": "2026-11-09T10:00"}}) == {"document_metadata": {"event_date": "2026-11-09T10:00"}}
    assert mark_utc([1, None, True, 2.5]) == [1, None, True, 2.5]


def test_nested_lists_and_objects_are_marked_throughout():
    payload = {"data": {"items": [{"checked_at": "2026-11-09T19:30:00", "outcome": "VERIFIED"}], "total": 1}}
    assert mark_utc(payload)["data"]["items"][0]["checked_at"] == "2026-11-09T19:30:00Z"


def test_the_api_sends_marked_times():
    response = TestClient(app).get("/health")
    assert response.status_code == 200  # the app starts with the marking response class
    assert app.router.default_response_class.__name__ == "UTCJSONResponse"
