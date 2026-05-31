import re

TAG_PATTERN = re.compile(r"<[^>]*>")


def sanitize_text(value: str) -> str:
    return TAG_PATTERN.sub("", value).strip()
