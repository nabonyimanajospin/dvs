import re
from datetime import datetime
from typing import Any

from fastapi.responses import JSONResponse


# A date and time with no time-zone marker, as Python writes a stored (UTC) time: "2026-11-09T15:08:03.755667".
_NAIVE_DATETIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?")
# Free-form fields people fill in themselves; their text is passed on exactly as typed.
_VERBATIM_KEYS = frozenset({"document_metadata", "metadata", "metadata_json", "custom_fields", "notes", "reason", "message"})


def mark_utc(value: Any, key: str | None = None) -> Any:
    """Every time DDVS stores is UTC, but it is written without a zone, so a browser reads "15:08" as 15:08 local
    time and shows a check made a moment ago as hours old. Add the "Z" (UTC) marker to every such time, so each
    page shows the right local time. Dates without a time, times that already carry a zone, and text people typed
    are left exactly as they are."""
    if key in _VERBATIM_KEYS:
        return value
    if isinstance(value, str):
        return f"{value}Z" if _NAIVE_DATETIME.fullmatch(value) else value
    if isinstance(value, datetime):
        return value.isoformat() if value.tzinfo else f"{value.isoformat()}Z"
    if isinstance(value, dict):
        return {k: mark_utc(v, k if isinstance(k, str) else None) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [mark_utc(item) for item in value]
    return value


class UTCJSONResponse(JSONResponse):
    """The JSON response for the whole API: the same as FastAPI's, with stored times marked as UTC."""

    def render(self, content: Any) -> bytes:
        return super().render(mark_utc(content))


def success_response(data: Any = None, request_id: str | None = None) -> dict[str, Any]:
    return {
        "success": True,
        "data": data,
        "error": None,
        "request_id": request_id,
    }


def error_response(message: str, code: str, request_id: str | None = None) -> dict[str, Any]:
    return {
        "success": False,
        "data": None,
        "error": {
            "message": message,
            "code": code,
        },
        "request_id": request_id,
    }
