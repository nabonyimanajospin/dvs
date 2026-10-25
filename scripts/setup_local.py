"""First-time local setup: writes dvs-backend/.env with fresh random secrets, creates the database, migrates it and
creates the restricted runtime role. Safe to run again: an existing .env is kept and the database steps are idempotent.

Run it through scripts/setup.ps1 (which also installs Python and Node packages). The PostgreSQL superuser password is read
from the DDVS_SETUP_PG_PASSWORD environment variable so that it never appears on a command line.
"""
from __future__ import annotations

import argparse
import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "dvs-backend"
FRONTEND = ROOT / "dvs-frontend"


def set_value(text: str, key: str, value: str) -> str:
    pattern = re.compile(rf"^{re.escape(key)}=.*$", re.MULTILINE)
    line = f"{key}={value}"
    if pattern.search(text):
        return pattern.sub(lambda _m: line, text, count=1)
    return text.rstrip("\n") + "\n" + line + "\n"


def write_env(args, pg_password: str) -> str | None:
    """Returns the generated super admin password when one was made up here, else None."""
    target = BACKEND / ".env"
    if target.exists() and not args.force:
        print(f"  kept the existing {target.relative_to(ROOT)} (use -Force to write a new one)")
        return None
    if target.exists():
        backup = target.with_suffix(".env.bak")
        shutil.copyfile(target, backup)
        print(f"  the old file was saved as {backup.name}")
    text = (BACKEND / ".env.example").read_text(encoding="utf-8")
    generated = None
    admin_password = args.admin_password
    if not admin_password:
        admin_password = generated = secrets.token_urlsafe(18)
    app_password = secrets.token_hex(16)
    host = f"{args.pg_host}:{args.pg_port}"
    for key, value in {
        "SECRET_KEY": secrets.token_hex(32),
        "AUDIT_HMAC_KEY": secrets.token_hex(32),
        "SIGNING_KEY_PASSWORD": secrets.token_hex(24),
        "SUPER_ADMIN_EMAIL": args.admin_email,
        "SUPER_ADMIN_PASSWORD": admin_password,
        "DVS_APP_DB_PASSWORD": app_password,
        "DATABASE_URL": f"postgresql+psycopg://dvs_app:{quote(app_password, safe='')}@{host}/{args.db_name}",
        "MIGRATION_DATABASE_URL": f"postgresql+psycopg://{quote(args.pg_user, safe='')}:{quote(pg_password, safe='')}@{host}/{args.db_name}",
        "SEED_DEMO_DATA": "true" if args.demo else "false",
    }.items():
        text = set_value(text, key, value)
    target.write_text(text, encoding="utf-8")
    print(f"  wrote {target.relative_to(ROOT)} with new random secrets")
    return generated


def create_database(args, pg_password: str) -> None:
    import psycopg
    from psycopg import sql

    try:
        conn = psycopg.connect(host=args.pg_host, port=args.pg_port, user=args.pg_user, password=pg_password,
                               dbname="postgres", autocommit=True, connect_timeout=8)
    except Exception as error:  # noqa: BLE001 - the reason is shown to the person running setup
        raise SystemExit(
            f"\nCould not sign in to PostgreSQL at {args.pg_host}:{args.pg_port} as '{args.pg_user}'.\n"
            f"  {str(error).strip().splitlines()[-1]}\n"
            "Check that PostgreSQL is running and that the password is the one you chose when you installed it.\n"
            "Run setup again with: .\\scripts\\setup.ps1 -PgPassword <password>   (or -PgUser / -PgPort if they differ)."
        )
    with conn:
        exists = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (args.db_name,)).fetchone()
        if exists:
            print(f"  database '{args.db_name}' already exists")
        else:
            conn.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(args.db_name)))
            print(f"  created database '{args.db_name}'")


def run_backend(*command: str) -> None:
    result = subprocess.run([sys.executable, *command], cwd=BACKEND)
    if result.returncode != 0:
        raise SystemExit(f"\nThis step failed: python {' '.join(command)}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-host", default="localhost")
    parser.add_argument("--pg-port", default="5432")
    parser.add_argument("--pg-user", default="postgres")
    parser.add_argument("--db-name", default="dvs")
    parser.add_argument("--admin-email", default="admin@dvs.rw")
    parser.add_argument("--admin-password", default="")
    parser.add_argument("--demo", action="store_true", help="also create demo institutions and one demo document")
    parser.add_argument("--force", action="store_true", help="replace an existing dvs-backend/.env")
    args = parser.parse_args()
    pg_password = os.environ.get("DDVS_SETUP_PG_PASSWORD", "")

    print("1/4  Settings file")
    generated = write_env(args, pg_password)
    print("2/4  Database")
    create_database(args, pg_password)
    print("3/4  Tables (migrations) and the restricted database role")
    run_backend("-m", "alembic", "upgrade", "head")
    run_backend("scripts/provision_audit_app_role.py")
    print("4/4  Website settings")
    local = FRONTEND / ".env.local"
    if not local.exists():
        shutil.copyfile(FRONTEND / ".env.local.example", local)
        print("  wrote dvs-frontend/.env.local")
    else:
        print("  kept the existing dvs-frontend/.env.local")

    print("\nSetup finished.")
    if generated:
        print(f"\n  Super admin sign-in (shown once, write it down):\n    email:    {args.admin_email}\n    password: {generated}")
    else:
        print(f"\n  Super admin email: {args.admin_email}   (the password is the SUPER_ADMIN_PASSWORD line in dvs-backend/.env)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
