import pytest

from app.core.config import Settings, _enforce_production_requirements

# _warn_default_secrets is the old name; it was merged into _enforce_production_requirements.
# Use the current name throughout this module.
_warn_default_secrets = _enforce_production_requirements


def _make_settings(**overrides):
    """Build a Settings object with safe production-like values.

    Short / invalid secrets are rejected by field_validators on the Settings
    class itself, so Settings(**bad_value) raises at construction time, not
    when _enforce_production_requirements is called.  Tests that check the
    field validators must expect the ValueError from the Settings constructor.
    Tests for the extra production-only checks (KMS, Redis, MinIO …) should
    build a valid Settings object first, then call _enforce_production_requirements
    with overrides applied afterwards.
    """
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


# ---------------------------------------------------------------------------
# Field-validator tests — short/weak secrets are rejected by Settings itself
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    ("setting", "value"),
    [
        ("SECRET_KEY", "s" * 31),
        ("AUDIT_HMAC_KEY", "a" * 31),
        ("SIGNING_KEY_PASSWORD", "k" * 23),
        ("SUPER_ADMIN_PASSWORD", "short"),
    ],
)
def test_settings_rejects_short_security_secrets(setting, value):
    """Settings construction must fail when a secret is too short."""
    with pytest.raises(ValueError):
        _make_settings(**{setting: value})


def test_settings_accepts_configured_security_secrets():
    """A fully configured settings object must construct without error."""
    _make_settings()  # raises on failure


# ---------------------------------------------------------------------------
# _enforce_production_requirements / _warn_default_secrets — extra prod checks
# ---------------------------------------------------------------------------

def test_production_accepts_valid_configuration():
    """A valid production Settings object must pass the extra checks."""
    _warn_default_secrets(_make_settings())


@pytest.mark.parametrize(
    ("setting", "value", "message"),
    [
        ("KMS_PROVIDER", "vault", "unsupported KMS_PROVIDER"),
        ("KMS_PROVIDER", "aws", "AWS_KMS_KEY_ID is required"),
        ("KMS_MASTER_KEY", "m" * 31, "KMS_MASTER_KEY must be at least 32"),
    ],
)
def test_production_rejects_invalid_key_management_configuration(setting, value, message):
    """Invalid KMS configuration must raise RuntimeError with the expected message."""
    with pytest.raises(RuntimeError, match=message):
        _warn_default_secrets(_make_settings(**{setting: value}))
