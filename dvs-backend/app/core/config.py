from pydantic_settings import BaseSettings, SettingsConfigDict
import warnings

_KNOWN_BAD_SECRETS = {
    "change-me",
    "change-audit-hmac-key",
    "change-signing-key-password",
    "ChangeThisNow123!",
    "secret",
    "password",
    "",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "DDVS API"
    ENV: str = "development"
    SECRET_KEY: str = "change-me"
    JWT_PRIVATE_KEY: str = ""
    JWT_PUBLIC_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    AUDIT_HMAC_KEY: str = "change-audit-hmac-key"
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@127.0.0.1:5432/dvs"
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_TIMEOUT: int = 30
    VERIFY_BASE_URL: str = "http://localhost:3000/verify"
    STORAGE_ROOT: str = "./storage"
    UPLOAD_DIR: str = "./storage"
    QR_DIR: str = "./storage/qr"
    LOGO_DIR: str = "./storage/logos"
    STAMPED_DIR: str = "./storage/stamped"
    API_PREFIX: str = "/api/v1"
    SUPER_ADMIN_EMAIL: str = "admin@dvs.rw"
    SUPER_ADMIN_PASSWORD: str = "ChangeThisNow123!"
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000", "http://127.0.0.1:3000",
        "http://localhost:3001", "http://127.0.0.1:3001",
        "http://localhost:3002", "http://127.0.0.1:3002",
        "http://localhost:3003", "http://127.0.0.1:3003",
        "http://localhost:3004", "http://127.0.0.1:3004",
        "http://localhost:3005", "http://127.0.0.1:3005",
    ]
    SIGNING_KEY_PASSWORD: str = "change-signing-key-password"
    COOKIE_DOMAIN: str = ""  # e.g., ".verify.rw" in production if using subdomains
    KMS_PROVIDER: str = "envelope"  # Supported: "envelope", "local", or "aws".
    KMS_MASTER_KEY: str = ""  # If unset, uses SIGNING_KEY_PASSWORD as master secret
    AWS_KMS_KEY_ID: str = ""
    AWS_REGION: str = "us-east-1"
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@ddvs.rw"
    SUPPORT_EMAIL: str = "support@ddvs.rw"
    REDIS_URL: str = ""
    REDIS_SECURITY_STATE_URL: str = ""
    FILE_HASH_CHECK_TTL_HOURS: int = 24
    OTP_CODE_LENGTH: int = 6
    OTP_CODE_TTL_SECONDS: int = 900
    MINIO_ENDPOINT: str = ""
    MINIO_ACCESS_KEY: str = ""
    MINIO_SECRET_KEY: str = ""
    MINIO_BUCKET: str = "dvs-storage"
    MINIO_SECURE: bool = False
    SENTRY_DSN: str = ""
    BILLING_CHARGES_ENABLED: bool = False
    # Card payments (Stripe Checkout). Set keys + BILLING_CHARGES_ENABLED=true to charge cards.
    STRIPE_SECRET_KEY: str = ""
    STRIPE_PUBLISHABLE_KEY: str = ""
    STRIPE_WEBHOOK_SECRET: str = ""
    # Shown to institutions when billing is on but they pay offline (cash / bank / mobile money).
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
    SEED_DEMO_DATA: bool = False
    # Secret token required to scrape /api/v1/metrics (Prometheus bearer token).
    # Leave empty in development; MUST be set in production.
    METRICS_TOKEN: str = ""
    # Feature Flag to enable/disable Phase One Payment & Trial Module
    ENABLE_PAYMENT_TRIAL_MODULE: bool = True
    # When true, restart overwrites the super-admin password from SUPER_ADMIN_PASSWORD.
    FORCE_SUPER_ADMIN_PASSWORD_RESET: bool = False
    # Google OAuth / Sign-in with Google Client ID
    GOOGLE_CLIENT_ID: str = ""




settings = Settings()


def _warn_default_secrets(s: Settings) -> None:
    """Enforce secret safety. Raises in production; warns in development."""
    is_prod = s.ENV and s.ENV.lower() == "production"

    checks = [
        (s.SECRET_KEY, "SECRET_KEY", 32, "Generate a 32+ char random value: python -c \"import secrets; print(secrets.token_hex(32))\""),
        (s.AUDIT_HMAC_KEY, "AUDIT_HMAC_KEY", 32, "Generate a 32+ char random value"),
        (s.SIGNING_KEY_PASSWORD, "SIGNING_KEY_PASSWORD", 24, "Generate a 24+ char random value"),
        (s.SUPER_ADMIN_PASSWORD, "SUPER_ADMIN_PASSWORD", 16, "Set a strong unique password (16+ chars)"),
    ]

    for value, name, min_length, hint in checks:
        if value in _KNOWN_BAD_SECRETS or len(value) < min_length:
            msg = f"FATAL: {name} is a known default or is shorter than {min_length} characters. {hint}"
            if is_prod:
                raise RuntimeError(msg)
            warnings.warn(f"{name} is a known default or is shorter than {min_length} characters — change before production. {hint}", UserWarning, stacklevel=2)

    if is_prod:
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
            raise RuntimeError("FATAL: METRICS_TOKEN must be set in production to protect the /metrics endpoint")


_warn_default_secrets(settings)
