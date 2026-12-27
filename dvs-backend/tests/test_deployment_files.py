"""The deployment files must match what the app needs to start (Docker itself is not run here)."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

# Without every one of these the production app exits at start (see core/config.py).
REQUIRED_TO_START = {
    "POSTGRES_USER", "POSTGRES_PASSWORD", "SECRET_KEY", "SUPER_ADMIN_EMAIL", "SUPER_ADMIN_PASSWORD",
    "SIGNING_KEY_PASSWORD", "AUDIT_HMAC_KEY", "DVS_APP_DB_PASSWORD", "METRICS_TOKEN",
    "REDIS_PASSWORD", "MINIO_ENDPOINT", "MINIO_ACCESS_KEY", "MINIO_SECRET_KEY",
    "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM",
    "CORS_ORIGINS", "VERIFY_BASE_URL", "NEXT_PUBLIC_API_BASE_URL",
}


def _declared() -> set[str]:
    text = (ROOT / ".env.production.example").read_text(encoding="utf-8")
    return set(re.findall(r"^([A-Z0-9_]+)=", text, re.M))


def test_the_example_env_lists_everything_the_app_needs_to_start():
    missing = sorted(REQUIRED_TO_START - _declared())
    assert not missing, f".env.production.example is missing: {missing}"


def test_every_variable_the_production_compose_file_requires_is_in_the_example():
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    required = set(re.findall(r"\$\{([A-Z0-9_]+)\}", compose))  # ${NAME} with no default
    missing = sorted(required - _declared())
    assert not missing, f"docker-compose.prod.yml needs variables the example does not list: {missing}"


def test_the_production_compose_file_keeps_the_database_and_backend_private():
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    published = re.findall(r"^\s+-\s+\"?(\d[\d.:]*:\d+)\"?\s*$", compose, re.M)
    assert not any(":5432" in port or ":8000" in port or ":6379" in port for port in published), published


def test_the_production_compose_file_does_not_depend_on_an_image_that_can_vanish():
    """MinIO stopped publishing Docker images and its pinned tag disappeared, which would have stopped any fresh deployment."""
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    images = re.findall(r"^\s+image:\s*(\S+)", compose, re.M)
    assert images, "no images found"
    assert not any("minio" in image.lower() for image in images), images
    assert not any(image.endswith(":latest") or ":" not in image for image in images), f"pin every image: {images}"


def test_the_billing_details_an_operator_is_told_to_set_actually_reach_the_backend():
    """The admin page tells the operator to put these four in .env; if the compose file does not forward them, nothing changes."""
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    for name in ("BILLING_COMPANY_NAME", "BILLING_COMPANY_TIN", "BILLING_MOMO_NUMBER", "BILLING_BANK_ACCOUNT"):
        line = re.search(rf"^\s+{name}:\s*(.+)$", compose, re.M)
        assert line, f"{name} is not passed to the backend"
        # The default must keep the PENDING marker: an empty value would count as configured and print blank invoices.
        assert "PENDING" in line.group(1), f"{name} needs a default that still says PENDING"



def test_the_domain_is_set_in_one_place_only():
    """nginx, certificates, links and cookies must all follow DDVS_DOMAIN; a second copy would be forgotten one day."""
    for name in ("nginx.conf", "nginx.http-bootstrap.conf"):
        config = (ROOT / "infra" / "nginx" / name).read_text(encoding="utf-8")
        names = re.findall(r"^\s*server_name\s+(.+);", config, re.M)
        assert names and all("${DDVS_DOMAIN}" in part for line in names for part in line.split()), f"{name}: {names}"
        certificates = re.findall(r"^\s*ssl_certificate(?:_key)?\s+(\S+);", config, re.M)
        assert all(path.startswith("/etc/letsencrypt/live/${DDVS_DOMAIN}/") for path in certificates), certificates
        # Anything else written as ${...} would be left as text and stop nginx from starting.
        assert set(re.findall(r"\$\{(\w+)\}", config)) == {"DDVS_DOMAIN"}
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    assert "/etc/nginx/templates/default.conf.template" in compose and 'NGINX_ENVSUBST_FILTER: "^DDVS_"' in compose
    example = (ROOT / ".env.production.example").read_text(encoding="utf-8")
    for name in ("NEXT_PUBLIC_API_BASE_URL", "VERIFY_BASE_URL", "CORS_ORIGINS"):
        assert "https://${DDVS_DOMAIN}" in re.search(rf"^{name}=(.*)$", example, re.M).group(1), name


def test_one_google_setting_reaches_both_the_backend_and_the_website_build():
    """Sign in with Google needs the id in two places: the backend (to check tokens) and the website build (to show the button)."""
    compose = (ROOT / "docker-compose.prod.yml").read_text(encoding="utf-8")
    assert re.search(r"^\s+GOOGLE_CLIENT_ID:\s*\$\{GOOGLE_CLIENT_ID:-\}\s*$", compose, re.M), "the backend does not receive GOOGLE_CLIENT_ID"
    assert re.search(r"^\s+NEXT_PUBLIC_GOOGLE_CLIENT_ID:\s*\$\{GOOGLE_CLIENT_ID:-\}\s*$", compose, re.M), "the website build does not receive it"
    dockerfile = (ROOT / "dvs-frontend" / "Dockerfile").read_text(encoding="utf-8")
    assert "ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID" in dockerfile and "ENV NEXT_PUBLIC_GOOGLE_CLIENT_ID" in dockerfile
    assert "GOOGLE_CLIENT_ID=" in (ROOT / ".env.production.example").read_text(encoding="utf-8")
