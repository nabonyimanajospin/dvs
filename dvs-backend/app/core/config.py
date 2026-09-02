from pydantic_settings import BaseSettings, SettingsConfigDict
import warnings


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "DVS API"
    ENV: str = "development"
    SECRET_KEY: str = "change-me"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/dvs"
    DB_POOL_SIZE: int = 10
    DB_MAX_OVERFLOW: int = 20
    DB_POOL_TIMEOUT: int = 30
    VERIFY_BASE_URL: str = "http://localhost:3000/verify"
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
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@dvs.rw"
    SUPPORT_EMAIL: str = "support@dvs.rw"
    REDIS_URL: str = ""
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
        "reference to support@dvs.rw — an administrator will activate your plan once confirmed."
    )
    SEED_DEMO_DATA: bool = True
    # Feature Flag to enable/disable Phase One Payment & Trial Module
    ENABLE_PAYMENT_TRIAL_MODULE: bool = True
    # When true, restart overwrites the super-admin password from SUPER_ADMIN_PASSWORD.
    FORCE_SUPER_ADMIN_PASSWORD_RESET: bool = False




settings = Settings()


def _warn_default_secrets(s: Settings) -> None:
    """Emit warnings for unsafe default secrets (non-fatal in development).

    If `ENV` is set to 'production', this will raise to force safe configuration.
    """
    if s.SECRET_KEY in ("change-me", ""):
        warnings.warn("SECRET_KEY is using the default value; change before production", UserWarning)
    if s.SUPER_ADMIN_PASSWORD in ("ChangeThisNow123!", ""):
        warnings.warn("SUPER_ADMIN_PASSWORD is using the default value; rotate before production", UserWarning)
    if s.SIGNING_KEY_PASSWORD in ("change-signing-key-password", ""):
        warnings.warn("SIGNING_KEY_PASSWORD is using the default value; change before production", UserWarning)

    if s.ENV and s.ENV.lower() == "production":
        missing = []
        if s.SECRET_KEY in ("change-me", ""):
            missing.append("SECRET_KEY")
        if s.SUPER_ADMIN_PASSWORD in ("ChangeThisNow123!", ""):
            missing.append("SUPER_ADMIN_PASSWORD")
        if s.SIGNING_KEY_PASSWORD in ("change-signing-key-password", ""):
            missing.append("SIGNING_KEY_PASSWORD")
        if not s.REDIS_URL:
            missing.append("REDIS_URL")
        if not s.MINIO_ENDPOINT:
            missing.append("MINIO_ENDPOINT")
        if not s.MINIO_ACCESS_KEY:
            missing.append("MINIO_ACCESS_KEY")
        if not s.MINIO_SECRET_KEY:
            missing.append("MINIO_SECRET_KEY")
        if missing:
            raise RuntimeError(f"Missing or unsafe env vars for production: {', '.join(missing)}")


_warn_default_secrets(settings)
