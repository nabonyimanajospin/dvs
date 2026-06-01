from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.responses import success_response
from app.core.security import create_access_token, create_refresh_token, hash_password, verify_password, ALGORITHM
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.models.user import User
from app.schemas.auth import CurrentUserOut, LoginRequest, TokenResponse
from app.schemas.common import ApiResponse
from jose import JWTError, jwt
from app.core.config import settings
from uuid import UUID
from app.services.login_limiter import LoginRateLimiter
from app.services.login_limiter_redis import RedisLoginRateLimiter

router = APIRouter()
_login_limiter = (
    RedisLoginRateLimiter(max_attempts=5, block_minutes=10)
    if settings.REDIS_URL
    else LoginRateLimiter(max_attempts=5, block_minutes=10)
)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


@router.post("/login", response_model=ApiResponse[TokenResponse])
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    client_ip = request.client.host if request.client else "unknown"
    normalized_email = payload.email.lower()
    limiter_key = f"{client_ip}:{normalized_email}"

    if _login_limiter.is_blocked(limiter_key):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    user = db.query(User).filter(User.email == normalized_email).first()

    if not user:
        institution = db.query(Institution).filter(Institution.official_email == normalized_email).first()
        if institution and institution.status == InstitutionStatus.pending:
            raise HTTPException(
                status_code=403,
                detail=(
                    "Your submission to join is under review. "
                    "Our admin team will contact you once approval is complete."
                ),
            )

    if not user or not verify_password(payload.password, user.password_hash):
        _login_limiter.record_failure(limiter_key)
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="User account is disabled")

    institution_id = getattr(user, "institution_id", None)
    if institution_id:
        inst = db.query(Institution).filter(Institution.id == institution_id).first()
        if inst and inst.status == InstitutionStatus.suspended:
            raise HTTPException(
                status_code=403,
                detail="Your institution has been suspended. Contact DVS support."
            )

    _login_limiter.record_success(limiter_key)
    access_token = create_access_token(str(user.id))
    refresh_token = create_refresh_token(str(user.id))
    return success_response(
        data={"access_token": access_token, "refresh_token": refresh_token, "token_type": "bearer"},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/refresh")
def refresh_token(payload: RefreshRequest, request: Request, db: Session = Depends(get_db)):
    credentials_exception = HTTPException(status_code=401, detail="Invalid or expired refresh token")
    try:
        data = jwt.decode(payload.refresh_token, settings.SECRET_KEY, algorithms=[ALGORITHM])
        if data.get("type") != "refresh":
            raise credentials_exception
        user_id = UUID(data.get("sub"))
    except (JWTError, ValueError):
        raise credentials_exception

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise credentials_exception

    access_token = create_access_token(str(user.id))
    return success_response(
        data={"access_token": access_token, "token_type": "bearer"},
        request_id=getattr(request.state, "request_id", None),
    )


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different from current password")

    user.password_hash = hash_password(payload.new_password)
    db.commit()
    return success_response(
        data={"status": "password_changed"},
        request_id=getattr(request.state, "request_id", None),
    )


@router.get("/me", response_model=ApiResponse[CurrentUserOut])
def me(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    terms_agreed = True
    if user.institution_id:
        inst = db.query(Institution).filter(Institution.id == user.institution_id).first()
        terms_agreed = bool(inst and getattr(inst, "terms_agreed_at", None))
    return success_response(
        data={
            "id": str(user.id),
            "email": user.email,
            "role": user.role.value,
            "institution_id": str(user.institution_id) if user.institution_id else None,
            "terms_agreed": terms_agreed,
        },
        request_id=getattr(request.state, "request_id", None),
    )
