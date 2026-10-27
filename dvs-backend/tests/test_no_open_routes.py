"""Every API route refuses a visitor who is not logged in, except the short list that is public on purpose.

If someone adds a new route and forgets to protect it, this test fails and names it.
"""
import re
import uuid

from fastapi.testclient import TestClient

from app.api import deps
from app.main import app

# Public on purpose: signing in and recovering access, public verification, health checks,
# downloadable templates, public plan prices, and starting an institution application.
PUBLIC = {
    ("POST", "/api/v1/auth/login"), ("POST", "/api/v1/auth/google"), ("POST", "/api/v1/auth/logout"),
    ("POST", "/api/v1/auth/forgot-password"), ("POST", "/api/v1/auth/reset-password"), ("POST", "/api/v1/auth/mfa/verify"),
    ("GET", "/api/v1/documents/bulk/template"), ("GET", "/api/v1/students/bulk/template"),
    ("POST", "/api/v1/documents/{public_document_id:path}/dispute"),
    ("GET", "/api/v1/institutions/pricing-tiers"), ("POST", "/api/v1/institutions/request"), ("POST", "/api/v1/institutions/request/{institution_id}/accreditation-file"),
    ("GET", "/api/v1/metrics"), ("GET", "/api/v1/metrics/"),  # needs METRICS_TOKEN, which production requires
    ("POST", "/api/v1/student-portal/logout"), ("POST", "/api/v1/student-portal/otp/request"),
    ("POST", "/api/v1/student-portal/otp/verify"),
    ("GET", "/api/v1/public/announcements"),  # notices for the public website
    ("GET", "/api/v1/system/status"),  # is maintenance mode on? (only that, for the website banner)
    ("GET", "/api/v1/system/health"),  # the same coarse yes/no list as /health/ready, for the status page
    ("GET", "/api/v1/verification/public/institutions"), ("GET", "/api/v1/verification/public/stats"),
    ("POST", "/api/v1/verification/verify-file"),
    ("GET", "/api/v1/verification/{public_document_id:path}"),
    ("POST", "/api/v1/verification/{public_document_id:path}/confirm-holder"),  # yes/no only, rate limited
    ("POST", "/api/v1/verification/{public_document_id:path}/otp/request"),
    ("POST", "/api/v1/verification/{public_document_id:path}/otp/verify"),
    ("GET", "/api/v1/verification/{public_document_id:path}/pdf"),
    ("POST", "/api/v1/verification/{public_document_id:path}/pin"),
    ("GET", "/api/v1/verification/{public_document_id:path}/qr"),
    ("POST", "/api/v1/webhooks/stripe"),  # protected by its own signature check
    ("GET", "/health"), ("GET", "/ready"), ("GET", "/health/ready"), ("GET", "/health/detailed"),
}


def _api_operations():
    """Every (method, path) the API offers, read from its own OpenAPI description.

    app.routes is not enough: this FastAPI keeps included routers behind a wrapper, so listing app.routes finds
    only a handful of routes. (This guard once passed while checking 4 of 184 routes.)
    """
    operations = []
    for path, methods in app.openapi()["paths"].items():
        for method in methods:
            if method.upper() in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                operations.append((method.upper(), path))
    return operations


def _plain(path: str) -> str:
    """"/x/{id:path}" and "/x/{document}" name the same route: compare the shape, not the parameter names."""
    return re.sub(r"[{][^}]*[}]", "{}", path)


def test_the_guard_really_sees_the_whole_api():
    operations = _api_operations()
    assert len(operations) > 150, f"only {len(operations)} operations found: the guard is not looking at the whole API"
    assert ("POST", "/api/v1/documents") in operations and ("GET", "/api/v1/admin/system") in operations


def test_a_visitor_who_is_not_logged_in_can_only_reach_the_public_routes(db):
    public = {(method, _plain(path)) for method, path in PUBLIC}
    app.dependency_overrides[deps.get_db] = lambda: db
    try:
        client = TestClient(app, raise_server_exceptions=False)
        open_routes = []
        for method, route_path in _api_operations():
            if (method, _plain(route_path)) in public:
                continue
            path = re.sub(r"\{[^}]*\}", lambda match: str(uuid.uuid4()), route_path)
            body = {} if method in {"POST", "PUT", "PATCH", "DELETE"} else None
            status = client.request(method, path, json=body).status_code
            if status not in (401, 403):
                open_routes.append((method, route_path, status))
        assert not open_routes, f"These routes answered a visitor who is not logged in: {open_routes}"
    finally:
        app.dependency_overrides.clear()
