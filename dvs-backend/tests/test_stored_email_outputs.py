"""One odd stored email address must never turn a response into a server error.

Input is checked strictly when an address is typed or imported. On the way out the stored value is simply echoed:
a strict re-check would make a .test/.local or hand-edited address break /auth/me or a whole list.
"""
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import EmailStr, TypeAdapter, ValidationError

from app.schemas.auth import CurrentUserOut, LoginRequest, LoginUserOut
from app.schemas.institution import InstitutionCreate, InstitutionOut, InstitutionUserOut

ODD = ["office@mercy.test", "jean@school.local", "name@@x.rw", "a@localhost"]


@pytest.mark.parametrize("stored", ODD)
def test_outputs_echo_a_stored_address_that_the_strict_input_rule_would_refuse(stored):
    with pytest.raises(ValidationError):
        TypeAdapter(EmailStr).validate_python(stored)  # this is why it used to fail

    assert CurrentUserOut(id="u1", email=stored, role="registrar").email == stored
    assert LoginUserOut(id="u1", email=stored, role="registrar").email == stored
    assert InstitutionUserOut(status="active", email=stored, role="registrar").email == stored

    institution = SimpleNamespace(id=uuid4(), name="Mercy College", code="MC", official_email=stored, status="approved", created_at="2026-01-01T00:00:00")
    assert InstitutionOut.model_validate(institution).official_email == stored


def test_typing_or_importing_an_address_is_still_checked_strictly():
    with pytest.raises(ValidationError):
        LoginRequest(email="not-an-email", password="x")
    with pytest.raises(ValidationError):
        InstitutionCreate(
            name="Mercy College", code="MC", official_email="name@@x.rw", password="long-enough-password", institution_type="University",
            registration_number="RN-1", accreditation_body="HEC", phone_number="+250788000000", physical_address="Kigali", applicant_name="A. Person",
        )
