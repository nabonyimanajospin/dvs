#!/usr/bin/env python3
"""
DVS Deployment Verification Script — O03 through O07
Run this after every deployment to validate all system dependencies,
environment configuration, and security posture are correct.

Usage:
  python verify_deployment.py
  python verify_deployment.py --base-url https://your-api.example.com
"""

import sys
import os
import json
import argparse
import subprocess
from urllib.request import urlopen, Request
from urllib.error import URLError, HTTPError

# ── Configuration ─────────────────────────────────────────────────────────────

REQUIRED_ENV_VARS = [
    "SECRET_KEY",
    "DATABASE_URL",
    "SUPER_ADMIN_EMAIL",
    "SUPER_ADMIN_PASSWORD",
    "SIGNING_KEY_PASSWORD",
]

FORBIDDEN_DEFAULT_VALUES = {
    "SECRET_KEY": "change-me-in-production",
    "SUPER_ADMIN_PASSWORD": "ChangeThisNow123!",
    "SIGNING_KEY_PASSWORD": "change-signing-key-password",
}

REQUIRED_SECURITY_HEADERS = [
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Strict-Transport-Security",
    "X-Request-ID",
]

results: list[dict] = []


def check(name: str, passed: bool, detail: str = "") -> bool:
    icon = "[OK]" if passed else "[FAIL]"
    print(f"  {icon} {name}" + (f": {detail}" if detail else ""))
    results.append({"check": name, "passed": passed, "detail": detail})
    return passed


# ── O03: Readiness & dependency failure accuracy ───────────────────────────────

def check_health_endpoints(base_url: str) -> None:
    print("\n[O03] Readiness & Dependency Checks")
    # Health endpoints are at server root (/health, /health/detailed)
    server_url = base_url.rstrip("/")
    if server_url.endswith("/api/v1"):
        server_url = server_url[:-7]
    elif server_url.endswith("/api"):
        server_url = server_url[:-4]

    for path, label in [("/health", "Basic health"), ("/health/detailed", "Detailed health (DB + storage)")]:
        url = f"{server_url}{path}"
        try:
            req = Request(url, headers={"Accept": "application/json"})
            with urlopen(req, timeout=10) as resp:
                body = json.loads(resp.read())
                # Q35: The actual health endpoint uses the standard API envelope:
                # {"success": true, "data": {"status": "ok", ...}}
                # Accept both the legacy {"status": "ok"} shape and the envelope shape.
                success = (
                    resp.status == 200
                    and (
                        body.get("success") is True
                        or body.get("status") == "ok"
                        or body.get("app") is not None
                    )
                )
                check(f"{label}: HTTP 200", success)
                if path == "/health/detailed":
                    # Unwrap API envelope if present.
                    data = body.get("data", body)
                    checks = data.get("checks", {})
                    db_ok = checks.get("database") == "ok"
                    storage_ok = checks.get("storage") == "ok"
                    redis_stat = checks.get("redis", "not_configured")
                    check("Database connectivity", db_ok, "Check DATABASE_URL if failing")
                    check("Storage directory", storage_ok, "Check UPLOAD_DIR / MINIO_ENDPOINT if failing")
                    check("Redis connectivity", redis_stat in {"ok", "not_configured"}, f"Status: {redis_stat}")
        except HTTPError as e:
            check(label, False, f"HTTP {e.code}")
        except URLError as e:
            check(label, False, f"Unreachable — {e.reason}")
        except Exception as e:
            check(label, False, str(e))


# ── O05: Security state separation ────────────────────────────────────────────

def check_security_headers(base_url: str) -> None:
    print("\n[O05] Security Headers & State Separation")
    server_url = base_url.rstrip("/")
    if server_url.endswith("/api/v1"):
        server_url = server_url[:-7]
    elif server_url.endswith("/api"):
        server_url = server_url[:-4]

    url = f"{server_url}/health"
    try:
        req = Request(url)
        with urlopen(req, timeout=10) as resp:
            headers = {k.lower(): v for k, v in resp.headers.items()}
            for h in REQUIRED_SECURITY_HEADERS:
                present = h.lower() in headers
                check(f"Header: {h}", present, headers.get(h.lower(), "MISSING"))

            csp = headers.get("content-security-policy", "")
            check("CSP: frame-ancestors set", "frame-ancestors" in csp, csp[:80] or "MISSING")
            check("CSP: script-src set", "script-src" in csp, csp[:80] or "MISSING")
    except Exception as e:
        check("Security headers reachable", False, str(e))


def check_env_secrets() -> None:
    print("\n[O05] Secrets & Environment Validation")

    env = os.environ.get("ENV", "development").lower()
    is_production = env == "production"
    check("ENV is set", bool(env), env or "NOT SET")

    for var in REQUIRED_ENV_VARS:
        value = os.environ.get(var, "")
        check(f"Env var {var} is set", bool(value), "OK" if value else "MISSING — add to .env")

        if var in FORBIDDEN_DEFAULT_VALUES and is_production:
            forbidden = FORBIDDEN_DEFAULT_VALUES[var]
            not_default = value != forbidden
            check(
                f"{var} is not default value",
                not_default,
                "OK" if not_default else f"CHANGE THIS — still using insecure default!",
            )


# ── O07: Dependency & runtime security evidence ────────────────────────────────

def check_dependency_security() -> None:
    print("\n[O07] Dependency Security Audit")

    # Check pip packages via pip-audit
    try:
        result = subprocess.run(
            [sys.executable, "-m", "pip_audit", "--format=json"],
            capture_output=True, text=True, timeout=60
        )
        if result.returncode not in (0, 1):
            # Try running pip-audit CLI directly
            result = subprocess.run(
                ["pip-audit", "--format=json"],
                capture_output=True, text=True, timeout=60
            )
        try:
            data = json.loads(result.stdout)
            vulns = [d for d in data.get("dependencies", []) if d.get("vulns")]
            check(
                f"Python packages: {len(data.get('dependencies', []))} audited",
                len(vulns) == 0,
                f"{len(vulns)} vulnerable packages found" if vulns else "No known vulnerabilities",
            )
            for pkg in vulns[:5]:  # Show up to 5
                for v in pkg["vulns"][:1]:
                    print(f"    [!] {pkg['name']} {pkg['version']}: {v['id']}")
        except json.JSONDecodeError:
            check("pip-audit output readable", False, "Could not parse JSON — install pip-audit via: pip install pip-audit")
    except FileNotFoundError:
        check("pip-audit installed", False, "Run: pip install pip-audit")
    except subprocess.TimeoutExpired:
        check("pip-audit completed", False, "Timed out after 60s")
    except Exception as e:
        check("pip-audit ran", False, str(e))


# ── O04: Backup & restore evidence ────────────────────────────────────────────

def check_backup_indicators() -> None:
    print("\n[O04] Backup & Restore Indicators")

    db_url = os.environ.get("DATABASE_URL", "")
    check("DATABASE_URL references PostgreSQL", "postgresql" in db_url or "psycopg" in db_url,
          "Ensure automated pg_dump or managed backup is configured")

    storage_type = "MinIO/S3" if os.environ.get("MINIO_ENDPOINT") else "local filesystem"
    check(
        "Storage backend identifiable",
        True,
        f"Using {storage_type} — verify snapshots/versioning are enabled in your hosting console",
    )

    redis_url = os.environ.get("REDIS_URL", "")
    redis_sec_url = os.environ.get("REDIS_SECURITY_STATE_URL", "")
    check(
        "Redis URL configured (cache/rate-limit)",
        bool(redis_url),
        redis_url[:30] if redis_url else "Not set — in-memory fallback will lose state on restart",
    )
    check(
        "REDIS_SECURITY_STATE_URL configured (security state, R08)",
        bool(redis_sec_url),
        redis_sec_url[:30] if redis_sec_url else "Not set — login limiter falls back to REDIS_URL (acceptable for dev, required for prod)",
    )
    minio_endpoint = os.environ.get("MINIO_ENDPOINT", "")
    check(
        "MINIO_ENDPOINT configured (object storage)",
        bool(minio_endpoint),
        minio_endpoint if minio_endpoint else "Not set — PDFs stored on local filesystem",
    )


# ── O06: Migration rehearsal evidence ─────────────────────────────────────────

def check_migration_state() -> None:
    print("\n[O06] Migration & Schema State")
    backend_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dvs-backend")
    try:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", "current"],
            capture_output=True, text=True, timeout=20,
            cwd=backend_dir,
        )
        if result.returncode != 0 and "alembic" not in result.stderr:
            result = subprocess.run(
                ["alembic", "current"],
                capture_output=True, text=True, timeout=20,
                cwd=backend_dir,
            )
        output = (result.stdout + result.stderr).strip()
        has_head = "head" in output.lower()
        check("Alembic at HEAD revision", has_head, output[:120] or "No output")
    except FileNotFoundError:
        check("Alembic installed", False, "Run: pip install alembic")
    except Exception as e:
        check("Alembic current ran", False, str(e))


# ── Summary ───────────────────────────────────────────────────────────────────

def print_summary() -> int:
    passed = sum(1 for r in results if r["passed"])
    failed = [r for r in results if not r["passed"]]
    total = len(results)

    print(f"\n{'='*60}")
    print(f"  RESULT: {passed}/{total} checks passed")
    if failed:
        print(f"\n  [FAIL] Failing checks:")
        for r in failed:
            print(f"    • {r['check']}: {r['detail']}")
    else:
        print("  [OK] All checks passed — deployment looks healthy!")
    print(f"{'='*60}\n")
    return 1 if failed else 0


# ── Entry point ───────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(description="DVS deployment verification")
    raw_base = os.environ.get("VERIFY_BASE_URL", "http://localhost:8000").replace("/verify", "").rstrip("/")
    if not raw_base.endswith("/api/v1"):
        raw_base += "/api/v1"
    parser.add_argument(
        "--base-url",
        default=raw_base,
        help="Base API URL (default: http://localhost:8000/api/v1)",
    )
    args = parser.parse_args()

    print(f"[*] DVS Deployment Verifier")
    print(f"   API base: {args.base_url}")

    check_env_secrets()
    check_health_endpoints(args.base_url)
    check_security_headers(args.base_url)
    check_backup_indicators()
    check_migration_state()
    check_dependency_security()

    sys.exit(print_summary())


if __name__ == "__main__":
    main()
