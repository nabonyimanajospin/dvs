from typing import Any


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
