"""Session tokens are accepted under exactly one configured algorithm."""
import base64
import json
import time

import pytest
from cryptography.hazmat.primitives import serialization as ser
from cryptography.hazmat.primitives.asymmetric import rsa
from jose import JWTError, jwt

from app.core import security
from app.core.config import Settings, _enforce_production_requirements
from app.core.config import settings

SECRET = "s" * 40


@pytest.fixture(scope="module")
def rsa_pair():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private = key.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()).decode()
    public = key.public_key().public_bytes(ser.Encoding.PEM, ser.PublicFormat.SubjectPublicKeyInfo).decode()
    return private, public


def _claims(**extra):
    now = time.time()
    return {"sub": "user-1", "type": "access", "iat": now, "exp": now + 600, **extra}


def _b64(data: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":")).encode()).rstrip(b"=").decode()


@pytest.fixture
def hs256_mode(monkeypatch):
    monkeypatch.setattr(settings, "SECRET_KEY", SECRET)
    monkeypatch.setattr(settings, "JWT_PRIVATE_KEY", "")
    monkeypatch.setattr(settings, "JWT_PUBLIC_KEY", "")


@pytest.fixture
def rs256_mode(monkeypatch, rsa_pair):
    private, public = rsa_pair
    monkeypatch.setattr(settings, "SECRET_KEY", SECRET)
    monkeypatch.setattr(settings, "JWT_PRIVATE_KEY", private)
    monkeypatch.setattr(settings, "JWT_PUBLIC_KEY", public)
    return private, public


def test_hs256_mode_accepts_its_own_tokens(hs256_mode):
    token = security.create_access_token("user-1")
    assert security.decode_session_token(token, "access")["sub"] == "user-1"


def test_hs256_mode_rejects_rs256_and_none_tokens(hs256_mode, rsa_pair):
    rs_token = jwt.encode(_claims(), rsa_pair[0], algorithm="RS256")
    none_token = f"{_b64({'alg': 'none', 'typ': 'JWT'})}.{_b64(_claims())}."
    for token in (rs_token, none_token):
        with pytest.raises(JWTError):
            security.decode_session_token(token, "access")


def test_rs256_mode_accepts_its_own_tokens(rs256_mode):
    token = security.create_access_token("user-1")
    assert jwt.get_unverified_header(token)["alg"] == "RS256"
    assert security.decode_session_token(token, "access")["sub"] == "user-1"


def test_rs256_mode_rejects_hs256_signed_with_secret_key(rs256_mode):
    """SECRET_KEY must not be able to mint sessions once RS256 is enabled."""
    forged = jwt.encode(_claims(), SECRET, algorithm="HS256")
    with pytest.raises(JWTError):
        security.decode_session_token(forged, "access")


def test_rs256_mode_rejects_hs256_signed_with_public_key_text(rs256_mode):
    """Classic algorithm confusion: HMAC the token with the public key as the secret."""
    _, public = rs256_mode
    stripped = "".join(line for line in public.splitlines() if "-----" not in line)
    forged = jwt.encode(_claims(), stripped, algorithm="HS256")
    with pytest.raises(JWTError):
        security.decode_session_token(forged, "access")


def test_wrong_token_type_is_rejected(hs256_mode):
    token = security.create_access_token("user-1")
    with pytest.raises(JWTError):
        security.decode_session_token(token, "refresh")


def _production(**overrides):
    values = {
        "ENV": "production",
        "SECRET_KEY": "s" * 32,
        "AUDIT_HMAC_KEY": "a" * 32,
        "SIGNING_KEY_PASSWORD": "k" * 24,
        "SUPER_ADMIN_PASSWORD": "admin-password-123",
        "REDIS_URL": "redis://localhost:6379/0",
        "MINIO_ENDPOINT": "localhost:9000",
        "MINIO_ACCESS_KEY": "storage-user",
        "MINIO_SECRET_KEY": "storage-secret",
        "SMTP_HOST": "smtp.example.test",
        "METRICS_TOKEN": "metrics-token",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


@pytest.mark.parametrize("half", [{"JWT_PRIVATE_KEY": "x"}, {"JWT_PUBLIC_KEY": "x"}])
def test_production_rejects_half_configured_rs256_keys(half):
    with pytest.raises(RuntimeError, match="JWT_PRIVATE_KEY and JWT_PUBLIC_KEY"):
        _enforce_production_requirements(_production(**half))


def test_production_accepts_hs256_only_and_full_rs256(rsa_pair):
    _enforce_production_requirements(_production())
    _enforce_production_requirements(
        _production(JWT_PRIVATE_KEY=rsa_pair[0], JWT_PUBLIC_KEY=rsa_pair[1])
    )
