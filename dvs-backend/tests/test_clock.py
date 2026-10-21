"""Business dates do not depend on the machine's timezone: Kigali is UTC+2 all year."""
from datetime import date, datetime, timezone

import pytest
from pydantic import ValidationError

from app.core import clock
from app.schemas.document import DocumentCreate


def _at(monkeypatch, year, month, day, hour, minute=0):
    monkeypatch.setattr(clock, "_now_utc", lambda: datetime(year, month, day, hour, minute, tzinfo=timezone.utc))


def test_after_22_00_utc_it_is_already_tomorrow_in_kigali(monkeypatch):
    _at(monkeypatch, 2026, 12, 31, 22, 30)
    assert clock.utc_today() == date(2026, 12, 31)
    assert clock.local_today() == date(2027, 1, 1)


def test_during_the_day_both_agree(monkeypatch):
    _at(monkeypatch, 2026, 6, 15, 9, 0)
    assert clock.utc_today() == clock.local_today() == date(2026, 6, 15)


def test_the_offset_comes_from_settings(monkeypatch):
    _at(monkeypatch, 2026, 3, 1, 23, 0)
    monkeypatch.setattr(clock.settings, "BUSINESS_UTC_OFFSET_HOURS", 0)
    assert clock.local_today() == date(2026, 3, 1)


def test_new_years_issue_year_is_accepted_in_kigali_two_hours_before_utc_midnight(monkeypatch):
    """A registrar in Kigali at 00:30 on 1 January may issue a 2027 document, even though the server clock says 2026."""
    _at(monkeypatch, 2026, 12, 31, 22, 30)
    fields = {"holder_name": "A B", "document_type": "CRT", "department": "Tech", "issue_year": 2027}
    assert DocumentCreate(**fields).issue_year == 2027
    with pytest.raises(ValidationError):
        DocumentCreate(**{**fields, "issue_year": 2028})
