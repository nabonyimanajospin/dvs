"""The /docs page must render under the app's own Content-Security-Policy, with no internet."""
from fastapi.testclient import TestClient

from app.main import app


def test_docs_page_loads_only_local_files_and_has_no_inline_script():
    client = TestClient(app)
    res = client.get("/docs")
    assert res.status_code == 200
    assert "script-src 'self';" in res.headers["content-security-policy"]
    assert "https://" not in res.text
    assert "<script>" not in res.text


def test_docs_assets_are_served():
    client = TestClient(app)
    for name in ("swagger-ui-bundle.js", "swagger-ui.css", "init.js"):
        assert client.get(f"/docs-assets/{name}").status_code == 200
