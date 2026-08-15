"""Upload validation tests for institution logos."""

import pytest

pytest.importorskip("fastapi")

from fastapi import HTTPException

from app.services.upload_validation import validate_logo_content


def test_validate_logo_content_accepts_png():
    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 20
    assert validate_logo_content(png) == ".png"


def test_validate_logo_content_accepts_jpeg():
    jpeg = b"\xff\xd8\xff" + b"\x00" * 20
    assert validate_logo_content(jpeg) == ".jpg"


def test_validate_logo_content_accepts_webp():
    webp = b"RIFF" + b"\x00" * 4 + b"WEBP" + b"\x00" * 8
    assert validate_logo_content(webp) == ".webp"


def test_validate_logo_content_rejects_invalid_bytes():
    with pytest.raises(HTTPException) as exc:
        validate_logo_content(b"not-an-image")
    assert exc.value.status_code == 400
