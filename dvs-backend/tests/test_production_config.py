import pytest

from app.core.config import Settings, _warn_default_secrets


def _production_settings(**overrides):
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


@pytest.mark.parametrize(
    ("setting", "value"),
    [
        ("SECRET_KEY", "s" * 31),
        ("AUDIT_HMAC_KEY", "a" * 31),
        ("SIGNING_KEY_PASSWORD", "k" * 23),
        ("SUPER_ADMIN_PASSWORD", "short"),
    ],
)
def test_production_rejects_short_security_secrets(setting, value):
    with pytest.raises((RuntimeError, ValueError), match=setting):
        _warn_default_secrets(_production_settings(**{setting: value}))


def test_production_accepts_configured_security_secrets():
    _warn_default_secrets(_production_settings())


@pytest.mark.parametrize(
    ("setting", "value", "message"),
    [
        ("KMS_PROVIDER", "vault", "unsupported KMS_PROVIDER"),
        ("KMS_PROVIDER", "aws", "AWS_KMS_KEY_ID is required"),
        ("KMS_MASTER_KEY", "m" * 31, "KMS_MASTER_KEY must be at least 32"),
    ],
)
def test_production_rejects_invalid_key_management_configuration(setting, value, message):
    with pytest.raises(RuntimeError, match=message):
        _warn_default_secrets(_production_settings(**{setting: value}))
