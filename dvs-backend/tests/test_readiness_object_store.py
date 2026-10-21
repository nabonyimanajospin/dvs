"""/health/ready really exercises the object store, so a bad endpoint, key or bucket is caught at start-up."""
import json

import pytest

from app import main
from app.services import storage as storage_module


class FakeStore:
    def __init__(self, fail=False, corrupt=False):
        self.fail, self.corrupt, self.files = fail, corrupt, {}

    def save(self, key, data):
        if self.fail:
            raise ConnectionError("cannot reach the object store")
        self.files[key] = data

    def read(self, key):
        return b"different" if self.corrupt else self.files[key]

    def delete(self, key):
        self.files.pop(key, None)


def _ready(monkeypatch, store, endpoint="s3.example.org"):
    monkeypatch.setattr(main.settings, "MINIO_ENDPOINT", endpoint)
    monkeypatch.setattr(storage_module, "storage", lambda: store)
    response = main.detailed_health()
    return response.status_code, json.loads(response.body)["checks"]


def test_a_working_object_store_is_ready_and_leaves_nothing_behind(monkeypatch):
    store = FakeStore()
    status, checks = _ready(monkeypatch, store)
    assert checks["object_store"] == "ok"
    assert store.files == {}  # the probe file is deleted again


@pytest.mark.parametrize("store", [FakeStore(fail=True), FakeStore(corrupt=True)])
def test_an_unreachable_or_wrong_object_store_makes_the_service_not_ready(monkeypatch, store):
    status, checks = _ready(monkeypatch, store)
    assert checks["object_store"] == "error"
    assert status == 503


def test_without_an_object_store_configured_it_is_reported_as_such(monkeypatch):
    monkeypatch.setattr(main.settings, "MINIO_ENDPOINT", "")
    response = main.detailed_health()
    assert json.loads(response.body)["checks"]["object_store"] == "not_configured"
