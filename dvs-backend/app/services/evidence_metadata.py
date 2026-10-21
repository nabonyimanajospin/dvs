"""
Metadata validation for document evidence types.
Each evidence type defines required keys, optional keys, and date keys.
- Required keys: must be present and non-empty
- Optional keys: may be present
- Date keys: must be ISO 8601 format YYYY-MM-DD if present
- Unknown keys: rejected to prevent silent typos
"""
import hashlib
import json
import re
from datetime import datetime, timezone

from fastapi import HTTPException
from app.core.clock import local_today

# ISO date pattern YYYY-MM-DD
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# Schema per evidence type
METADATA_SCHEMA: dict[str, dict] = {
    "full_transcript": {
        "required": [],
        "optional": [],
        "date_keys": [],
    },
    "training_record": {
        "required": [],
        "optional": ["duration", "sessions", "assessor_name"],
        "date_keys": [],
    },
    "completion": {
        "required": [],
        "optional": ["duration", "assessor_name"],
        "date_keys": [],
    },
    "attendance": {
        "required": ["event_name", "event_date"],
        "optional": ["attendance_duration", "confirmation_method", "reference_number"],
        "date_keys": ["event_date"],
    },
    "membership": {
        "required": ["membership_type", "valid_from", "valid_until"],
        "optional": [],
        "date_keys": ["valid_from", "valid_until"],
    },
    "clearance": {
        "required": ["issue_date"],
        "optional": ["clearance_type", "valid_until"],
        "date_keys": ["issue_date", "valid_until"],
    },
    "none": {
        "required": [],
        "optional": [],
        "date_keys": [],
    },
}

GLOBAL_OPTIONAL_KEYS: set[str] = {"reissue_of", "reissue_reason", "supersedes", "correction_note", "qr_position", "created_via"}
ALLOWED_CREATED_VIA: set[str] = {"bulk_template"}


def validate_metadata(evidence_type: str, metadata: dict) -> dict:
    """
    Validate and clean metadata for the given evidence type.
    Returns cleaned metadata dict.
    Raises HTTPException on validation failure.
    """
    schema = METADATA_SCHEMA.get(evidence_type)
    if schema is None:
        raise HTTPException(status_code=422, detail=f"Unknown evidence type: {evidence_type}")

    allowed_keys = set(schema["required"]) | set(schema["optional"]) | GLOBAL_OPTIONAL_KEYS

    # Reject unknown keys
    unknown = set(metadata.keys()) - allowed_keys
    if unknown:
        raise HTTPException(
            status_code=422,
            detail=f"Unknown metadata fields for evidence type '{evidence_type}': {', '.join(sorted(unknown))}. "
                   f"Allowed fields: {', '.join(sorted(allowed_keys)) or 'none'}",
        )

    # Check required keys
    missing = [k for k in schema["required"] if not metadata.get(k, "")]
    if missing:
        raise HTTPException(
            status_code=422,
            detail=f"Missing required metadata for evidence type '{evidence_type}': {', '.join(missing)}",
        )

    # Validate date format for date keys
    for key in schema["date_keys"]:
        value = metadata.get(key)
        if value:
            if not _ISO_DATE.match(str(value)):
                raise HTTPException(
                    status_code=422,
                    detail=f"Metadata field '{key}' must be in YYYY-MM-DD format, got: '{value}'",
                )
            # Also validate it is a real date
            try:
                parsed_date = datetime.strptime(str(value), "%Y-%m-%d").date()
            except ValueError:
                raise HTTPException(
                    status_code=422,
                    detail=f"Metadata field '{key}' is not a valid date: '{value}'",
                ) from None
            if key in {"event_date", "issue_date", "valid_from"} and parsed_date > local_today():
                raise HTTPException(
                    status_code=422,
                    detail=f"Metadata field '{key}' cannot be in the future",
                )

    if metadata.get("valid_from") and metadata.get("valid_until"):
        valid_from = datetime.strptime(str(metadata["valid_from"]), "%Y-%m-%d").date()
        valid_until = datetime.strptime(str(metadata["valid_until"]), "%Y-%m-%d").date()
        if valid_until < valid_from:
            raise HTTPException(status_code=422, detail="valid_until cannot be before valid_from")

    if "qr_position" in metadata:
        from app.services.pdf_embed import normalize_position

        pos = normalize_position(str(metadata["qr_position"]))
        if pos is None:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Invalid qr_position '{metadata['qr_position']}'. Must be one of: bottom_left, bottom_right, "
                    "top_left, top_right, or custom:X,Y with X and Y between 0 and 1."
                ),
            )
        metadata["qr_position"] = pos

    if "created_via" in metadata:
        via = str(metadata["created_via"]).strip()
        if via not in ALLOWED_CREATED_VIA:
            raise HTTPException(
                status_code=422,
                detail=f"Invalid created_via '{metadata['created_via']}'. Must be one of: {', '.join(sorted(ALLOWED_CREATED_VIA))}",
            )
        metadata["created_via"] = via

    return metadata


def metadata_canonical_hash(metadata: dict) -> str:
    """Return a stable SHA-256 hex digest of the metadata dict for signature inclusion."""
    try:
        canonical = json.dumps(metadata, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Metadata contains invalid numeric values (NaN or Infinity)") from exc
    return hashlib.sha256(canonical.encode()).hexdigest()



def compute_membership_status(metadata: dict) -> str:
    """Return ACTIVE or EXPIRED based on valid_until in metadata."""
    valid_until = metadata.get("valid_until")
    if not valid_until:
        return "UNKNOWN"
    try:
        expiry = datetime(
            *[int(p) for p in str(valid_until).split("-")], tzinfo=timezone.utc
        )
        return "ACTIVE" if datetime.now(timezone.utc) <= expiry else "EXPIRED"
    except (ValueError, TypeError):
        return "UNKNOWN"


def compute_clearance_status(metadata: dict) -> str:
    """Return VALID or EXPIRED based on valid_until in metadata."""
    valid_until = metadata.get("valid_until")
    if not valid_until:
        return "VALID"
    try:
        expiry = datetime(
            *[int(p) for p in str(valid_until).split("-")], tzinfo=timezone.utc
        )
        return "VALID" if datetime.now(timezone.utc) <= expiry else "EXPIRED"
    except (ValueError, TypeError):
        return "VALID"
