import re
import unicodedata

# Strip dangerous tags AND their inner content (script, style, iframe, etc.)
_DANGEROUS_BLOCK = re.compile(
    r"<(script|style|iframe|object|embed|form|input|button|select|textarea)"
    r"[\s\S]*?</\1>",
    re.IGNORECASE,
)
# Strip all remaining HTML tags (keeps the text between safe tags)
_TAG_PATTERN = re.compile(r"<[^>]*>")
_WHITESPACE_PATTERN = re.compile(r"\s+")


def _collapse_whitespace(value: str) -> str:
    return _WHITESPACE_PATTERN.sub(" ", value).strip()


def sanitize_text(value: str) -> str:
    """Strip HTML from user-supplied text and normalize Unicode (NFC).

    Dangerous tags (script, style, iframe …) are removed including their
    inner content. All other tags are stripped but their text content is
    kept (e.g. <b>Name</b> → Name).
    """
    if not value:
        return ""
    value = unicodedata.normalize("NFC", value)
    value = _DANGEROUS_BLOCK.sub("", value)
    value = _TAG_PATTERN.sub("", value)
    return _collapse_whitespace(value)


def normalize_for_matching(value: str | None) -> str:
    """Normalize text for case-insensitive duplicate matching."""
    if value is None:
        return ""
    value = unicodedata.normalize("NFC", value)
    value = _DANGEROUS_BLOCK.sub("", value)
    value = _TAG_PATTERN.sub("", value)
    return _collapse_whitespace(value).casefold()


