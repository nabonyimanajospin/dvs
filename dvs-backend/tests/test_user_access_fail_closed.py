"""Delegation lookup must fail closed: only a genuine RoleDelegation row may elevate a role."""
import uuid
from types import SimpleNamespace
from unittest.mock import MagicMock

from app.models.enums import UserRole
from app.services.user_access import get_active_delegation, get_effective_role


def _user(role=UserRole.auditor, institution_id="inst"):
    return SimpleNamespace(id=uuid.uuid4(), role=role, institution_id=institution_id)


def test_non_delegation_lookup_result_never_elevates():
    # A MagicMock session returns a truthy MagicMock from .first(); that is NOT a delegation.
    db = MagicMock()
    user = _user()
    assert get_active_delegation(db, user) is None
    assert get_effective_role(db, user) == UserRole.auditor


def test_user_without_institution_attribute_is_not_elevated():
    db = MagicMock()
    user = SimpleNamespace(id=uuid.uuid4(), role=UserRole.registrar)
    assert get_active_delegation(db, user) is None
    assert get_effective_role(db, user) == UserRole.registrar


def test_unusable_session_is_not_elevated():
    user = _user(role=UserRole.registrar)
    assert get_active_delegation(iter([None]), user) is None
    assert get_effective_role(iter([None]), user) == UserRole.registrar


def test_super_admin_without_institution_is_untouched():
    db = MagicMock()
    user = _user(role=UserRole.super_admin, institution_id=None)
    assert get_effective_role(db, user) == UserRole.super_admin
    db.query.assert_not_called()
