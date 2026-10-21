from pydantic import BaseModel, EmailStr


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class GoogleLoginRequest(BaseModel):
    id_token: str


class LoginUserOut(BaseModel):
    id: str
    # Plain text on the way OUT: it was checked when it came in, and a strict re-check here would turn one
    # odd stored address (for example a .test or .local one) into a server error for the whole response.
    email: str
    role: str
    effective_role: str | None = None
    is_primary_admin: bool = False
    delegation: dict | None = None
    institution_id: str | None = None
    plan_slug: str | None = None
    plan_name: str | None = None
    terms_agreed: bool = True
    must_change_password: bool = False
    mfa_enabled: bool = False
    must_enroll_mfa: bool = False


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str | None = None
    token_type: str = "bearer"
    user: LoginUserOut | None = None


class CurrentUserOut(BaseModel):
    id: str
    # Plain text on the way OUT: it was checked when it came in, and a strict re-check here would turn one
    # odd stored address (for example a .test or .local one) into a server error for the whole response.
    email: str
    role: str
    effective_role: str | None = None
    is_primary_admin: bool = False
    delegation: dict | None = None
    institution_id: str | None = None
    plan_slug: str | None = None
    plan_name: str | None = None
    terms_agreed: bool = True
    must_change_password: bool = False
    mfa_enabled: bool = False
    must_enroll_mfa: bool = False
