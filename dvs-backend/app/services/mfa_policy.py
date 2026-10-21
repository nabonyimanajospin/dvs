"""Platform administrators must use two-step sign-in (when the operator turns the requirement on).

The most powerful account in the system should not rely on a password alone. The requirement is a setting
(``REQUIRE_SUPER_ADMIN_MFA``): off on a laptop and in tests, on by default in the production Docker stack.

It never locks anyone out. An administrator without MFA can still sign in and reach the pages that set MFA up
(``/auth/me``, ``/auth/mfa/*``, change password, sign out); every other administrator action is refused until it is on.
If the phone is lost, the recovery codes or ``scripts/reset_super_admin_password.py --reset-mfa`` get the account back
(the next sign-in then asks for MFA to be set up again).
"""
from app.core.config import settings
from app.models.enums import UserRole
from app.models.user import User

MFA_REQUIRED_MESSAGE = (
    "Two-step sign-in is required for platform administrators. Turn it on under Security, then try again."
)


def mfa_enrollment_required(user: User) -> bool:
    """True when this person is a platform administrator who must set up two-step sign-in before doing anything else."""
    return bool(
        settings.REQUIRE_SUPER_ADMIN_MFA
        and user.role == UserRole.super_admin
        and not getattr(user, "mfa_enabled", False)
    )
