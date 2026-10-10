"""A batch that cannot fit in the remaining trial quota is refused up front, before anything is issued."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.services.trial_service import check_batch_fits


def _inst(**kw):
    now = datetime.now(timezone.utc)
    base = dict(trial_paused=False, billing_status="trial", docs_issued_count=140, trial_doc_quota=150,
                trial_start_date=now - timedelta(days=5), trial_end_date=now + timedelta(days=60))
    base.update(kw)
    return SimpleNamespace(**base)


def test_a_batch_that_fits_is_allowed():
    check_batch_fits(_inst(), 10)


def test_a_batch_that_does_not_fit_is_refused_with_the_numbers():
    with pytest.raises(HTTPException) as caught:
        check_batch_fits(_inst(), 11)
    detail = caught.value.detail
    assert detail["code"] == "BATCH_EXCEEDS_QUOTA" and detail["remaining"] == 10 and detail["requested"] == 11
    assert "Nothing has been issued" in detail["message"]


def test_paid_institutions_are_not_limited_by_the_trial_quota():
    check_batch_fits(_inst(billing_status="active_paid"), 5000)
