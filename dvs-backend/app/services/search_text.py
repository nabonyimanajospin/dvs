"""Safe text for LIKE searches.

In a LIKE pattern, % matches any text and _ matches any single character. A person who types
"100%" or "A_B" into a search box means those exact characters, so they are escaped here.
Use `column.ilike(like_contains(text), escape=LIKE_ESCAPE)`.
"""

LIKE_ESCAPE = "\\"


def like_contains(text: str) -> str:
    """A "contains" pattern that matches the given text literally."""
    escaped = (
        text.strip()
        .replace(LIKE_ESCAPE, LIKE_ESCAPE * 2)
        .replace("%", LIKE_ESCAPE + "%")
        .replace("_", LIKE_ESCAPE + "_")
    )
    return f"%{escaped}%"
