"""
DDVS Application Settings.

All secrets (SECRET_KEY, AUDIT_HMAC_KEY, SIGNING_KEY_PASSWORD, SUPER_ADMIN_PASSWORD)
have NO hardcoded defaults. The application will refuse to start unless they are
supplied via environment variables or the .env file, regardless of ENV mode.

Generate values with:
    python -c "import secrets; print(secrets.token_hex(32))"
"""
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_KNOWN_BAD_SECRETS = {
    "change-me",
    "change-audit-hmac-key",
    "change-signing-key-password",
    "ChangeThisNow123!",
    "secret",
    "password",
    "changeme",
    "placeholder",
    "",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "DDVS API"
    ENV: str = "development"

    # -------------------------------------------------------------------------
    # SECRETS — no defaults. Must be set via .env or environment variables.
    # The validators below raise ValueError at startup if any is missing,
    # a known placeholder, or too short — in ALL environments.
    # -------------------------------------------------------------------------
    SECRET_KEY: str
    AUDIT_HMAC_KEY: str
    # Comma-separated retired keys; verify_audit_chain() only — never used when writing rows.
    AUDIT_HMAC_LEGACY_KEYS: str = ""
    SIGNING_KEY_PASSWORD: str
    SUPER_ADMIN_PASSWORD: str

    @field_validator("SECRET_KEY")
    @classmethod
    def secret_key_must_be_secure(cls, v: str) -> str:
        if not v or v.strip() in _KNOWN_BAD_SECRETS or len(v) < 32:
            raise ValueError(
                "SECRET_KEY must be set to a secure random value of at least 32 characters. "
                "Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        return v

    @field_validator("AUDIT_HMAC_KEY")
    @classmethod
    def audit_hmac_key_must_be_secure(cls, v: str) -> str:
        if not v or v.strip() in _KNOWN_BAD_SECRETS or len(v) < 32:
            raise ValueError(
                "AUDIT_HMAC_KEY must be set to a secure random value of at least 32 characters. "
                "Generate one with: python -c \"import secrets; print(secrets.token_hex(32))\""
            )
        return v

    @field_validator("SIGNING_KEY_PASSWORD")
    @classmethod
    def signing_key_password_must_be_secure(cls, v: str) -> str:
        if not v or v.strip() in _KNOWN_BAD_SECRETS or len(v) < 24:
            raise ValueError(
                "SIGNING_KEY_PASSWORD must be set to a secure random value of at least 24 characters. "
                "Generate one with: python -c \"import secrets; print(secrets.token_hex(24))\""
            )
        return v

    @field_validator("SUPER_ADMIN_PASSWORD")
    @classmethod
    def super_admin_password_must_be_secure(cls, v: str) -> str:
        if not v or v.strip() in _KNOWN_BAD_SECRETS or len(v) < 16:
            raise ValueError(
                "SUPER_ADMIN_PASSWORD must be at least 16 characters and not a known placeholder. "
                "Set a strong unique password."
            )
        return v

    # -------------------------------------------------------------------------
    # JWT — RS256 asymmetric keys (preferred). Falls back to HS256+SECRET_KEY.
    # -------------------------------------------------------------------------
    JWT_PRIVATE_KEY: str = ""
    JWT_PUBLIC_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # -------------------------------------------------------------------------
    # Database
    # -------------------------------------------------------------------------
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/dvs"
    # Superuser URL for Alembic only. Runtime DATABASE_URL must be dvs_app.
    MIGRATION_DATABASE_URL: str = ""
    # Used only by scripts/provision_audit_app_role.py. Not a runtime secret.
    DVS_APP_DB_PASSWORD: str = ""
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_TIMEOUT: int = 30

    # -------------------------------------------------------------------------
    # URLs & Paths
    # -------------------------------------------------------------------------
    VERIFY_BASE_URL: str = "http://localhost:3000/verify"
    STORAGE_ROOT: str = "./storage"
    UPLOAD_DIR: str = "./storage"
    QR_DIR: str = "./storage/qr"
    LOGO_DIR: str = "./storage/logos"
    STAMPED_DIR: str = "./storage/stamped"
    API_PREFIX: str = "/api/v1"

    # -------------------------------------------------------------------------
    # Super-admin identity
    # -------------------------------------------------------------------------
    SUPER_ADMIN_EMAIL: str = "admin@dvs.rw"

    # -------------------------------------------------------------------------
    # CORS
    # -------------------------------------------------------------------------
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000", "http://127.0.0.1:3000",
        "http://localhost:3001", "http://127.0.0.1:3001",
        "http://localhost:3002", "http://127.0.0.1:3002",
        "http://localhost:3003", "http://127.0.0.1:3003",
        "http://localhost:3004", "http://127.0.0.1:3004",
        "http://localhost:3005", "http://127.0.0.1:3005",
    ]

    # -------------------------------------------------------------------------
    # Cookies
    # -------------------------------------------------------------------------
    COOKIE_DOMAIN: str = ""  # e.g., ".verify.rw" in production if using subdomains

    # -------------------------------------------------------------------------
    # KMS
    # -------------------------------------------------------------------------
    KMS_PROVIDER: str = "envelope"  # Supported: "envelope", "local", or "aws".
    KMS_MASTER_KEY: str = ""  # If unset, uses SIGNING_KEY_PASSWORD as master secret
    AWS_KMS_KEY_ID: str = ""
    AWS_REGION: str = "us-east-1"
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""

    # -------------------------------------------------------------------------
    # SMTP / Email
    # -------------------------------------------------------------------------
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@ddvs.rw"
    SUPPORT_EMAIL: str = "support@ddvs.rw"
    # What "today" means to the people using the system. Rwanda is UTC+2 all year (see app/core/clock.py).
    BUSINESS_UTC_OFFSET_HOURS: int = 2

    # -------------------------------------------------------------------------
    # Redis
    # -------------------------------------------------------------------------
    REDIS_URL: str = ""
    REDIS_SECURITY_STATE_URL: str = ""

    # -------------------------------------------------------------------------
    # File integrity / OTP
    # -------------------------------------------------------------------------
    FILE_HASH_CHECK_TTL_HOURS: int = 24
    OTP_CODE_LENGTH: int = 6
    OTP_CODE_TTL_SECONDS: int = 900

    # -------------------------------------------------------------------------
    # MinIO / Object Storage
    # -------------------------------------------------------------------------
    MINIO_ENDPOINT: str = ""
    MINIO_ACCESS_KEY: str = ""
    MINIO_SECRET_KEY: str = ""
    MINIO_BUCKET: str = "dvs-storage"
    MINIO_SECURE: bool = False

    # -------------------------------------------------------------------------
    # Observability
    # -------------------------------------------------------------------------
    SENTRY_DSN: str = ""
    # Secret token required to scrape /api/v1/metrics (Prometheus bearer token).
    # Leave empty in development; MUST be set in production.
    METRICS_TOKEN: str = ""
    # Who is told when the watchdog finds a problem (default: the platform administrator), and an optional
    # webhook (Slack, Discord, Telegram bridge, ntfy.sh ...) for a second channel that works even when email does not.
    ALERT_EMAIL: str = ""
    ALERT_WEBHOOK_URL: str = ""
    # A backup older than this raises an alert. The nightly backup should report every 24 hours.
    BACKUP_MAX_AGE_HOURS: int = 26

    # -------------------------------------------------------------------------
    # Billing / Stripe
    # -------------------------------------------------------------------------
    BILLING_CHARGES_ENABLED: bool = False
    STRIPE_SECRET_KEY: str = ""
    STRIPE_PUBLISHABLE_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    BILLING_MANUAL_PAYMENT_INSTRUCTIONS: str = (
        "Pay by bank transfer, mobile money, or cash. Send your institution code and payment "
        "reference to support@ddvs.rw — an administrator will activate your plan once confirmed."
    )
    # Official company/issuer details used on generated invoices.
    # MUST be set to real values before invoice generation is enabled.
    # As long as any value contains "[PENDING]", the invoice endpoint returns 503.
    BILLING_COMPANY_NAME: str = "[COMPANY_NAME_PENDING]"
    BILLING_COMPANY_TIN: str = "[COMPANY_TIN_PENDING]"
    BILLING_MOMO_NUMBER: str = "[MOMO_NUMBER_PENDING — DO NOT SEND YET]"
    BILLING_BANK_ACCOUNT: str = "[BANK_ACCOUNT_PENDING]"

    # -------------------------------------------------------------------------
    # Feature Flags & Seeding
    # -------------------------------------------------------------------------
    SEED_DEMO_DATA: bool = False
    ENABLE_PAYMENT_TRIAL_MODULE: bool = True
    # When true, restart overwrites the super-admin password from SUPER_ADMIN_PASSWORD.
    FORCE_SUPER_ADMIN_PASSWORD_RESET: bool = False
    # Platform administrators must set up two-step sign-in before doing anything else (see services/mfa_policy.py).
    # Off by default (laptops, tests); the production Docker stack turns it on.
    REQUIRE_SUPER_ADMIN_MFA: bool = False

    # -------------------------------------------------------------------------
    # Google OAuth
    # -------------------------------------------------------------------------
    GOOGLE_CLIENT_ID: str = ""


settings = Settings()


def _enforce_production_requirements(s: Settings) -> None:
    """Additional production-only checks that are not expressible as field validators."""
    if not (s.ENV and s.ENV.lower() == "production"):
        return

    kms_provider = (s.KMS_PROVIDER or "envelope").lower().strip()
    if kms_provider not in {"envelope", "local", "aws"}:
        raise RuntimeError(
            f"FATAL: unsupported KMS_PROVIDER '{s.KMS_PROVIDER}'. "
            "Choose 'envelope', 'local', or 'aws'."
        )
    if kms_provider == "aws" and not s.AWS_KMS_KEY_ID:
        raise RuntimeError("FATAL: AWS_KMS_KEY_ID is required when KMS_PROVIDER=aws")
    if s.KMS_MASTER_KEY and len(s.KMS_MASTER_KEY) < 32:
        raise RuntimeError("FATAL: KMS_MASTER_KEY must be at least 32 characters")
    if bool(s.JWT_PRIVATE_KEY) != bool(s.JWT_PUBLIC_KEY):
        # A half-configured pair would silently fall back to HS256 and ignore the keys.
        raise RuntimeError(
            "FATAL: set both JWT_PRIVATE_KEY and JWT_PUBLIC_KEY (RS256), or neither (HS256 with SECRET_KEY)"
        )
    if not s.REDIS_URL:
        raise RuntimeError("FATAL: REDIS_URL is required for production")
    if not s.MINIO_ENDPOINT:
        raise RuntimeError("FATAL: MINIO_ENDPOINT is required for production")
    if not s.MINIO_ACCESS_KEY:
        raise RuntimeError("FATAL: MINIO_ACCESS_KEY is required for production")
    if not s.MINIO_SECRET_KEY:
        raise RuntimeError("FATAL: MINIO_SECRET_KEY is required for production")
    if not s.SMTP_HOST:
        raise RuntimeError("FATAL: SMTP_HOST is required for production — OTP emails will not work")
    if not s.METRICS_TOKEN:
        raise RuntimeError(
            "FATAL: METRICS_TOKEN must be set in production to protect the /metrics endpoint"
        )


_enforce_production_requirements(settings)
_warn_default_secrets = _enforce_production_requirements
