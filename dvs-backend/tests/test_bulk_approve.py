"""Bulk approve pending documents — safe per-item handling."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.models.enums import DocumentStatus, UserRole
from app.services.document_service import approve_documents_bulk


def test_approve_documents_bulk_empty_raises():
    db = MagicMock()
    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=uuid4(),
        institution=SimpleNamespace(name="U", status="approved"),
    )
    with patch("app.services.document_service.require_operational_institution"):
        with pytest.raises(HTTPException) as exc:
            approve_documents_bulk(db, actor, [])
    assert exc.value.status_code == 400


def test_approve_documents_bulk_partial_success():
    db = MagicMock()
    # begin_nested context manager
    nested = MagicMock()
    nested.__enter__ = MagicMock(return_value=None)
    nested.__exit__ = MagicMock(return_value=False)
    db.begin_nested.return_value = nested

    actor = SimpleNamespace(
        id=uuid4(),
        role=UserRole.institution_admin,
        institution_id=uuid4(),
        institution=SimpleNamespace(name="U", status="approved"),
    )

    ok_row = SimpleNamespace(
        public_document_id="DOC-OK",
        holder_name="Ada",
        status=DocumentStatus.active,
        institution_id=actor.institution_id,
        institution=actor.institution,
        student=None,
        holder_email=None,
    )

    def fake_approve(db_arg, actor_arg, public_document_id, commit=True):
        if public_document_id == "DOC-BAD":
            raise HTTPException(status_code=400, detail="Document is not pending approval")
        return ok_row

    with patch("app.services.document_service.require_operational_institution"), patch(
        "app.services.document_service.approve_document_record", side_effect=fake_approve
    ), patch("app.services.document_service._invalidate_document_read_caches"), patch(
        "app.services.document_service._notify_holder_document_approved"
    ):
        db.query.return_value.filter.return_value.first.return_value = ok_row
        result = approve_documents_bulk(db, actor, ["DOC-OK", "DOC-BAD", "DOC-OK"])

    assert result["approved_count"] == 1
    assert result["failed_count"] == 1
    assert result["total"] == 2  # duplicate DOC-OK deduped
    assert result["failed"][0]["public_document_id"] == "DOC-BAD"
    db.commit.assert_called()
