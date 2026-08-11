import re
import uuid

# Auto-generated IDs: INSTITUTION-TYPE-YEAR-TAIL (e.g. AUCA-DEG-2026-1E7E2BD5103C)
_STANDARD_DOCUMENT_ID_PATTERN = re.compile(
    r"\b([A-Z0-9]{2,12}-[A-Z0-9]{1,12}-\d{4}-[A-Z0-9]{4,12})\b",
    re.IGNORECASE,
)
_CUSTOM_DOCUMENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9\-_/]+$")


def generate_public_document_id(institution_code: str, document_type: str, year: int) -> str:
    random_tail = uuid.uuid4().hex[:12].upper()
    inst = institution_code.strip().upper()
    dtype = document_type.strip().upper()[:4]
    return f"{inst}-{dtype}-{year}-{random_tail}"


def looks_like_public_document_id(candidate: str) -> bool:
    text = candidate.strip()
    if len(text) < 8 or len(text) > 80:
        return False
    if _STANDARD_DOCUMENT_ID_PATTERN.fullmatch(text):
        return True
    return bool(_CUSTOM_DOCUMENT_ID_PATTERN.match(text))


def extract_document_ids_from_text(text: str) -> list[str]:
    """Extract plausible DDVS document IDs from PDF text (strict patterns only)."""
    seen: set[str] = set()
    ordered: list[str] = []
    for match in _STANDARD_DOCUMENT_ID_PATTERN.finditer(text or ""):
        candidate = match.group(1).strip()
        if candidate not in seen and looks_like_public_document_id(candidate):
            seen.add(candidate)
            ordered.append(candidate)
    return ordered
