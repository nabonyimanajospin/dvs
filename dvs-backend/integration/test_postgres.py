"""Run separately from tests/: this suite never mocks the PostgreSQL driver.

RUN_POSTGRES_TESTS=1 DATABASE_URL=<disposable database> pytest integration -q
Migrate the disposable database first. Tests insert synthetic records.
"""
import os
import ast
import re
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from uuid import UUID, uuid4

import pytest

if os.environ.get("RUN_POSTGRES_TESTS") != "1":
    pytest.skip("Requires an explicitly enabled disposable PostgreSQL database", allow_module_level=True)

from jose import jwt
from sqlalchemy import select, text
from app.core.database import Base, SessionLocal, engine
from app.core.config import settings
from app.core.security import ALGORITHM, hash_password
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.user import User
from app.models.logs import AuditLog
from app.models.refresh_session import RefreshSession
from app.services.audit import write_audit_log, _compute_chain_hash, _iso_utc
from app.services.refresh_session_service import issue_refresh_token, rotate_refresh_token


def _protected_routes():
    directory = Path(__file__).resolve().parents[1] / "app/api/v1"
    prefixes = {}
    for node in ast.walk(ast.parse((directory / "router.py").read_text())):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "include_router":
            prefixes[node.args[0].value.id] = next((ast.literal_eval(k.value) for k in node.keywords if k.arg == "prefix"), "")
    for file in (directory / "endpoints").glob("*.py"):
        for function in ast.parse(file.read_text(encoding="utf-8-sig")).body:
            if not isinstance(function, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            defaults = " ".join(ast.unparse(d) for d in function.args.defaults + function.args.kw_defaults if d)
            if not any(name in defaults for name in ("require_roles", "require_active_roles", "require_compliant_roles",
                "require_password_changed_roles", "get_current_user", "get_current_student_email")):
                continue
            for decorator in function.decorator_list:
                if isinstance(decorator, ast.Call) and isinstance(decorator.func, ast.Attribute) and decorator.func.attr in {"get", "post", "patch", "put", "delete"}:
                    path = "/api/v1" + prefixes[file.stem] + ast.literal_eval(decorator.args[0])
                    yield decorator.func.attr.upper(), re.sub(r"\{[^}]+\}", str(UUID(int=1)), path)


@pytest.mark.parametrize("method,path", list(_protected_routes()))
def test_every_declared_protected_endpoint_rejects_anonymous(method, path):
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app, raise_server_exceptions=False)
    try:
        response = client.request(method, path, json={})
        assert response.status_code == 401, (method, path, response.status_code, response.text)
    finally:
        client.close()


def test_every_model_column_exists_in_migrated_database():
    assert engine.dialect.name == "postgresql"
    with engine.connect() as connection:
        for table in Base.metadata.sorted_tables:
            connection.execute(select(table).limit(0))
        labels = connection.execute(text(
            "SELECT enumlabel FROM pg_enum JOIN pg_type ON pg_type.oid=enumtypid "
            "WHERE typname='institution_status'"
        )).scalars().all()
        assert "needs_info" in labels


@pytest.mark.parametrize("path", ["/health", "/health/detailed", "/api/v1/verification/public/stats",
                                   "/api/v1/verification/public/institutions"])
def test_public_read_endpoints_against_postgres(path):
    from fastapi.testclient import TestClient
    from app.main import app
    client = TestClient(app)
    try:
        response = client.get(path)
        assert response.status_code == 200, response.text
    finally:
        client.close()


def test_refresh_token_cannot_be_rotated_twice_concurrently():
    with SessionLocal() as db:
        user = User(email=f"audit-{uuid4()}@example.test", password_hash="unused",
                    role=UserRole.super_admin, is_active=True)
        db.add(user)
        db.commit()
        user_id = user.id
        token = issue_refresh_token(db, user_id)
        token_id = jwt.decode(token, settings.SECRET_KEY, algorithms=[ALGORITHM])["jti"]

    def rotate():
        with SessionLocal() as db:
            try:
                return rotate_refresh_token(db, user_id, token_id)
            except ValueError:
                return None
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: rotate(), range(2)))
    assert sum(result is not None for result in results) == 1
    with SessionLocal() as db:
        rows = db.query(RefreshSession).filter(RefreshSession.user_id == user_id).all()
        assert len(rows) == 2
        assert all(row.revoked_at is not None for row in rows)


def test_parallel_audit_writers_produce_one_chain():
    def write(number):
        with SessionLocal() as db:
            for offset in range(2):
                write_audit_log(db, "integration.audit", "test", f"{number}-{offset}", None, "test")
            db.commit()
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(write, range(4)))
    with SessionLocal() as db:
        previous = None
        for row in db.query(AuditLog).order_by(AuditLog.id).all():
            assert row.chain_hash == _compute_chain_hash(
                previous, row.action, row.target_type, row.target_id,
                str(row.actor_user_id) if row.actor_user_id else None,
                row.actor_role, _iso_utc(row.created_at), row.metadata_json,
            )
            previous = row.chain_hash


def test_real_login_password_change_and_tenant_isolation():
    from fastapi.testclient import TestClient
    from app.main import app
    from app.models.student import Student

    suffix = uuid4().hex[:10]
    with SessionLocal() as db:
        institution = Institution(name=f"Audit {suffix}", code=suffix,
            official_email=f"audit-{suffix}@example.test", status=InstitutionStatus.approved,
            terms_agreed_at=datetime.now(timezone.utc))
        other = Institution(name=f"Other {suffix}", code=f"o{suffix}",
            official_email=f"other-{suffix}@example.test", status=InstitutionStatus.approved)
        db.add_all([institution, other])
        db.flush()
        email = f"staff-{suffix}@example.org"
        user = User(email=email, password_hash=hash_password("InitialPassword123!"),
            role=UserRole.institution_admin, institution_id=institution.id, is_active=True)
        db.add(user)
        db.flush()
        student = Student(institution_id=other.id, student_number=suffix,
                          full_name="Other institution student", created_by=user.id)
        db.add(student)
        db.commit()
        student_id = student.id

    with TestClient(app) as client:
        response = client.post("/api/v1/auth/login", json={"email": email, "password": "InitialPassword123!"})
        assert response.status_code == 200, response.text
        assert client.get(f"/api/v1/students/{student_id}").status_code == 404
        response = client.post("/api/v1/auth/change-password",
            headers={"X-CSRF-Token": client.cookies["csrf_token"]},
            json={"current_password": "InitialPassword123!", "new_password": "ChangedPassword456!"})
        assert response.status_code == 200, response.text
        assert client.get("/api/v1/auth/me").status_code == 200
        response = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": client.cookies["csrf_token"]})
        assert response.status_code == 200
        assert client.get("/api/v1/auth/me").status_code == 401
