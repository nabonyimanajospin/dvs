"""Approving more than 50 documents must fail in the open, not drop the rest."""

from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models.enums import InstitutionStatus, UserRole
from app.services.document_service import MAX_BULK_APPROVE, approve_documents_bulk


def _actor():
    return SimpleNamespace(
        role=UserRole.institution_admin,
        institution_id=uuid4(),
        institution=SimpleNamespace(status=InstitutionStatus.approved),
    )


def test_sixty_ids_are_rejected_and_nothing_is_approved():
    db = MagicMock()
    ids = [str(uuid4()) for _ in range(60)]
    with pytest.raises(HTTPException) as exc:
        approve_documents_bulk(db, _actor(), ids)
    assert exc.value.status_code == 400
    assert str(60) in str(exc.value.detail)
    assert str(MAX_BULK_APPROVE) in str(exc.value.detail)
    db.query.assert_not_called()
