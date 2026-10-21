"""Today's date, in a way that does not depend on which machine the server runs on.

``date.today()`` uses the server's own timezone, so the same code gave different answers on a laptop and on a
UTC server. Use one of these instead:

* ``utc_today()``   for report windows over timestamps, which the database stores in UTC.
* ``local_today()`` for what a person in Rwanda would call "today": issue years, birth dates, "not in the future".
  Rwanda is UTC+2 all year (no daylight saving), so between 22:00 and midnight UTC it is already tomorrow in Kigali.
"""
from datetime import date, datetime, timedelta, timezone

from app.core.config import settings


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def utc_today() -> date:
    return _now_utc().date()


def local_today() -> date:
    return (_now_utc() + timedelta(hours=settings.BUSINESS_UTC_OFFSET_HOURS)).date()
