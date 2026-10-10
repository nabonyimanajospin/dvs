#!/usr/bin/env python
"""Create/update dvs_app: DML on all tables except audit_logs (SELECT+INSERT only).

Must connect as a superuser (MIGRATION_DATABASE_URL). Password: DVS_APP_DB_PASSWORD.
Idempotent. Does not print the password.
"""
from __future__ import annotations

import os
import sys
from urllib.parse import urlparse

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, text

from app.core.audit_privileges import APP_DB_ROLE, AUDIT_LOGS_TABLE
from app.core.config import settings


def _migration_url() -> str:
    url = (settings.MIGRATION_DATABASE_URL or "").strip() or settings.DATABASE_URL
    return url


def _password() -> str:
    pwd = (os.environ.get("DVS_APP_DB_PASSWORD") or settings.DVS_APP_DB_PASSWORD or "").strip()
    if len(pwd) < 16:
        raise SystemExit("Set DVS_APP_DB_PASSWORD to a random value of at least 16 characters.")
    return pwd


def provision() -> None:
    admin_url = _migration_url()
    parsed = urlparse(admin_url.replace("postgresql+psycopg://", "postgresql://", 1))
    dbname = (parsed.path or "/dvs").lstrip("/").split("?")[0] or "dvs"
    password = _password()

    migrator = parsed.username or "postgres"
    engine = create_engine(admin_url, isolation_level="AUTOCOMMIT")
    with engine.connect() as conn:
        raw = conn.connection.driver_connection
        exists = conn.execute(
            text("SELECT 1 FROM pg_roles WHERE rolname = :r"),
            {"r": APP_DB_ROLE},
        ).scalar()
        from psycopg import sql

        if exists:
            raw.execute(
                sql.SQL("ALTER ROLE {} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD {}").format(
                    sql.Identifier(APP_DB_ROLE),
                    sql.Literal(password),
                )
            )
        else:
            raw.execute(
                sql.SQL(
                    "CREATE ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD {}"
                ).format(sql.Identifier(APP_DB_ROLE), sql.Literal(password))
            )

        raw.execute(
            sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
                sql.Identifier(dbname), sql.Identifier(APP_DB_ROLE)
            )
        )
        conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {APP_DB_ROLE}"))
        conn.execute(text(f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {APP_DB_ROLE}"))
        conn.execute(text(f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {APP_DB_ROLE}"))
        conn.execute(
            text(
                f"""
                DO $$
                DECLARE r record;
                BEGIN
                  FOR r IN
                    SELECT n.nspname AS nsp, t.typname AS typ
                    FROM pg_type t
                    JOIN pg_namespace n ON n.oid = t.typnamespace
                    WHERE n.nspname = 'public' AND t.typtype IN ('e', 'd')
                  LOOP
                    EXECUTE format('GRANT USAGE ON TYPE %I.%I TO %I', r.nsp, r.typ, '{APP_DB_ROLE}');
                  END LOOP;
                END $$;
                """
            )
        )
        conn.execute(text(f"REVOKE ALL ON TABLE {AUDIT_LOGS_TABLE} FROM PUBLIC"))
        conn.execute(text(f"REVOKE ALL ON TABLE {AUDIT_LOGS_TABLE} FROM {APP_DB_ROLE}"))
        conn.execute(text(f"GRANT SELECT, INSERT ON TABLE {AUDIT_LOGS_TABLE} TO {APP_DB_ROLE}"))
        seq = conn.execute(text("SELECT pg_get_serial_sequence(:t, 'id')"), {"t": AUDIT_LOGS_TABLE}).scalar()
        if seq:
            conn.execute(text(f"REVOKE ALL ON SEQUENCE {seq} FROM {APP_DB_ROLE}"))
            conn.execute(text(f"GRANT USAGE, SELECT ON SEQUENCE {seq} TO {APP_DB_ROLE}"))
        raw.execute(
            sql.SQL(
                "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA public "
                "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {}"
            ).format(sql.Identifier(migrator), sql.Identifier(APP_DB_ROLE))
        )
        raw.execute(
            sql.SQL(
                "ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA public "
                "GRANT USAGE, SELECT ON SEQUENCES TO {}"
            ).format(sql.Identifier(migrator), sql.Identifier(APP_DB_ROLE))
        )

    print(f"Role {APP_DB_ROLE} provisioned on database {dbname}.")
    print("Point DATABASE_URL at that role. Keep MIGRATION_DATABASE_URL on the superuser.")


if __name__ == "__main__":
    provision()
