"""Fail-closed audit_logs privileges: the runtime role may INSERT and SELECT only."""
from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

AUDIT_LOGS_TABLE = "audit_logs"
APP_DB_ROLE = "dvs_app"
REQUIRED_PRIVILEGES = ("SELECT", "INSERT")
FORBIDDEN_PRIVILEGES = ("UPDATE", "DELETE", "TRUNCATE")


def _is_postgresql(db: Session) -> bool:
    try:
        bind = db.get_bind()
        return bool(bind and bind.dialect.name == "postgresql")
    except Exception:
        return False


def table_privileges(db: Session, table: str = AUDIT_LOGS_TABLE) -> dict[str, bool]:
    names = REQUIRED_PRIVILEGES + FORBIDDEN_PRIVILEGES
    selects = ", ".join(
        f"has_table_privilege(current_user, :table, '{priv}') AS {priv.lower()}"
        for priv in names
    )
    row = db.execute(text(f"SELECT {selects}"), {"table": table}).mappings().one()
    return {priv: bool(row[priv.lower()]) for priv in names}


def assert_runtime_cannot_mutate_audit_logs(db: Session) -> None:
    """Refuse to run if this connection can rewrite or drop audit_logs rows.

    SQLite (unit tests) has no GRANT model and is skipped. PostgreSQL superusers
    bypass REVOKE; connecting as one always fails this check.
    """
    if not _is_postgresql(db):
        return
    privs = table_privileges(db)
    missing = [p for p in REQUIRED_PRIVILEGES if not privs[p]]
    forbidden = [p for p in FORBIDDEN_PRIVILEGES if privs[p]]
    if missing or forbidden:
        raise RuntimeError(
            "FATAL: the application database role must have SELECT and INSERT on "
            f"{AUDIT_LOGS_TABLE} and must not have UPDATE, DELETE, or TRUNCATE. "
            f"Have={privs}. Provision role {APP_DB_ROLE} with "
            "scripts/provision_audit_app_role.py and point DATABASE_URL at it. "
            "Keep MIGRATION_DATABASE_URL on a superuser for Alembic only."
        )
