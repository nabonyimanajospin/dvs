"""Reverse match: search certificate text for the recipient list.

Names are normalized only for comparison. The original spelling is kept on the
recipient row. Nothing in this module writes to the database.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from app.services.batch_limits import (
    TIER4_MAX_CANDIDATES,
    TIER4_MAX_EDIT,
    TIER4_MIN_SHARED_TOKENS,
    TIER4_SINGLE_TOKEN_MIN_LEN,
)

_TITLE_TOKENS = frozenset({"mr", "mrs", "ms", "miss", "dr", "prof", "professor"})
_PUNCT_TO_SPACE = re.compile(r"[-'’.,_/]+")
_NON_WORD = re.compile(r"[^\w\s]", flags=re.UNICODE)
_SPACE = re.compile(r"\s+")

REASON_ID = "Matched by student ID."
REASON_NAME = "Name matches exactly."
REASON_ORDER = "Same name, different order. Please confirm."
REASON_POSSIBLE = "Possible match. Please check."
REASON_SEVERAL = "Several names found. Which one is the holder?"
REASON_ID_CONFLICT = "ID and name belong to different people."
REASON_NONE = "No registered person found in this file."
REASON_SCAN = "No readable text (scanned or flattened)"
REASON_FILE = "Matched by file name."
REASON_FILE_GUESS = "The file name suggests this person. Please confirm."
REASON_TOO_MANY = "Too many similar names to suggest safely."
REASON_UNREADABLE = "This file could not be read."


@dataclass(frozen=True)
class RecipientView:
    id: str
    full_name: str
    student_number: str | None = None
    file_name: str | None = None


@dataclass(frozen=True)
class _Person:
    id: str
    full_name: str
    name_tokens: list[str]
    number_tokens: list[str]
    normalized_name: str
    file_name: str | None


@dataclass
class MatchDecision:
    status: str
    tier: int | None
    method: str
    reason: str
    detail: str = ""
    recipient_id: str | None = None
    candidate_ids: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        if self.status == "auto_confirmed" and len(self.candidate_ids) != 1:
            raise RuntimeError("A match can be automatic only when one person fits.")


def normalize_text(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value or "")
    without_marks = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    folded = without_marks.casefold()
    spaced = _PUNCT_TO_SPACE.sub(" ", folded)
    spaced = _NON_WORD.sub(" ", spaced)
    return _SPACE.sub(" ", spaced).strip()


def name_tokens(value: str) -> list[str]:
    return [token for token in normalize_text(value).split() if token not in _TITLE_TOKENS and len(token) > 1]


def levenshtein(left: str, right: str) -> int:
    if left == right:
        return 0
    if abs(len(left) - len(right)) > TIER4_MAX_EDIT:
        return TIER4_MAX_EDIT + 1
    previous = list(range(len(right) + 1))
    for index, left_char in enumerate(left, start=1):
        current = [index]
        for inner, right_char in enumerate(right, start=1):
            current.append(
                min(
                    current[inner - 1] + 1,
                    previous[inner] + 1,
                    previous[inner - 1] + (left_char != right_char),
                )
            )
        previous = current
    return previous[-1]


def _contains_sequence(haystack: list[str], needle: list[str]) -> bool:
    width = len(needle)
    if width == 0 or width > len(haystack):
        return False
    for start in range(len(haystack) - width + 1):
        if haystack[start : start + width] == needle:
            return True
    return False


def _window_same_words(haystack: list[str], needle: list[str]) -> bool:
    width = len(needle)
    if width < 2 or width > len(haystack):
        return False
    needed = Counter(needle)
    for start in range(len(haystack) - width + 1):
        if Counter(haystack[start : start + width]) == needed:
            return True
    return False


def _one_extra(person: list[str], window: list[str]) -> bool:
    if len(person) < TIER4_MIN_SHARED_TOKENS or len(window) != len(person) + 1:
        return False
    for skip in range(len(window)):
        if window[:skip] + window[skip + 1 :] == person:
            return True
    return False


def _one_missing(person: list[str], window: list[str]) -> bool:
    shared = len(window)
    if shared < TIER4_MIN_SHARED_TOKENS or len(person) != shared + 1:
        return False
    for skip in range(len(person)):
        if person[:skip] + person[skip + 1 :] == window:
            return True
    return False


def _one_spelling_change(person: list[str], window: list[str]) -> bool:
    if len(person) != len(window) or person == window:
        return False
    if len(person) < TIER4_MIN_SHARED_TOKENS:
        return False
    changes = 0
    for left, right in zip(person, window):
        if left == right:
            continue
        changes += 1
        distance = levenshtein(left, right)
        if changes > 1 or not 1 <= distance <= TIER4_MAX_EDIT:
            return False
    return changes == 1


def _tier4_kind(person: list[str], text: list[str]) -> str | None:
    if not person or not text:
        return None
    if len(person) == 1:
        word = person[0]
        if len(word) < TIER4_SINGLE_TOKEN_MIN_LEN:
            return None
        for token in text:
            distance = levenshtein(word, token)
            if token != word and 1 <= distance <= TIER4_MAX_EDIT:
                return "spelling"
        return None
    width = len(person)
    for start in range(max(0, len(text) - width)):
        window = text[start : start + width + 1]
        if _one_extra(person, window):
            return "middle"
    if width >= TIER4_MIN_SHARED_TOKENS + 1:
        for start in range(len(text) - (width - 1) + 1):
            window = text[start : start + width - 1]
            if _one_missing(person, window):
                return "middle"
    for start in range(len(text) - width + 1):
        if _one_spelling_change(person, text[start : start + width]):
            return "spelling"
    return None


def _prepare(recipient: RecipientView) -> _Person | None:
    tokens = name_tokens(recipient.full_name)
    if not tokens:
        return None
    number = normalize_text(recipient.student_number or "")
    number_tokens = number.split() if number and len(number.replace(" ", "")) >= 4 else []
    file_name = Path(recipient.file_name).name.casefold() if recipient.file_name else None
    return _Person(
        id=str(recipient.id),
        full_name=recipient.full_name,
        name_tokens=tokens,
        number_tokens=number_tokens,
        normalized_name=" ".join(tokens),
        file_name=file_name or None,
    )


def _decision(
    status: str,
    tier: int | None,
    method: str,
    reason: str,
    people: list[_Person],
    detail: str = "",
    recipient: _Person | None = None,
) -> MatchDecision:
    return MatchDecision(
        status=status,
        tier=tier,
        method=method,
        reason=reason,
        detail=detail,
        recipient_id=recipient.id if recipient else None,
        candidate_ids=[person.id for person in people],
    )


def _file_name_hits(filename: str, people: list[_Person]) -> list[_Person]:
    base = Path(filename or "").name.casefold()
    if not base:
        return []
    return [person for person in people if person.file_name and person.file_name == base]


def _file_name_suggestion(filename: str, people: list[_Person]) -> MatchDecision | None:
    """A student number or a full name written inside the file's own name, e.g. 2026-RTB-001.pdf.

    Scans and photos have no text to read, so the file name is often the only clue. It is
    never trusted on its own: one person is only ever suggested, for a human to confirm.
    """
    stem = normalize_text(Path(filename or "").stem)
    tokens = stem.split()
    if not tokens:
        return None
    by_number = [p for p in people if p.number_tokens and _contains_sequence(tokens, p.number_tokens)]
    if by_number:
        if len(by_number) == 1:
            return _decision("needs_confirmation", None, "file_number", REASON_FILE_GUESS, by_number)
        return _decision("conflict", None, "file_number", REASON_SEVERAL, by_number)
    # Names need at least two words so a lone first name in a file name cannot pick someone.
    by_name = [
        p for p in people
        if len(p.name_tokens) >= 2
        and (_contains_sequence(tokens, p.name_tokens) or _window_same_words(tokens, p.name_tokens))
    ]
    if len(by_name) == 1:
        return _decision("needs_confirmation", None, "file_name_person", REASON_FILE_GUESS, by_name)
    if len(by_name) > 1:
        return _decision("conflict", None, "file_name_person", REASON_SEVERAL, by_name)
    return None


def _scan_or_file(filename: str, people: list[_Person], *, unreadable: bool) -> MatchDecision:
    hits = _file_name_hits(filename, people)
    if len(hits) == 1:
        return _decision("auto_confirmed", None, "file_name", REASON_FILE, hits, recipient=hits[0])
    if len(hits) > 1:
        return _decision("conflict", None, "file_name", REASON_SEVERAL, hits)
    suggestion = _file_name_suggestion(filename, people)
    if suggestion:
        return suggestion
    if unreadable:
        return _decision("unresolved", None, "unreadable", REASON_UNREADABLE, [])
    return _decision("unresolved", None, "no_text", REASON_SCAN, [])


def match_certificate(
    text: str,
    filename: str,
    recipients: list[RecipientView],
    *,
    text_status: str = "readable",
) -> MatchDecision:
    people = [person for person in (_prepare(recipient) for recipient in recipients) if person is not None]
    if text_status == "unreadable":
        return _scan_or_file(filename, people, unreadable=True)
    tokens = name_tokens(text or "")
    if text_status == "no_text" or not tokens:
        return _scan_or_file(filename, people, unreadable=False)

    id_hits = [person for person in people if person.number_tokens and _contains_sequence(tokens, person.number_tokens)]
    exact_hits = [person for person in people if _contains_sequence(tokens, person.name_tokens)]
    exact_ids = {person.id for person in exact_hits}
    reorder_hits = [
        person
        for person in people
        if person.id not in exact_ids and _window_same_words(tokens, person.name_tokens)
    ]
    strong_ids = {person.id for person in id_hits + exact_hits + reorder_hits}
    tier4: list[tuple[str, _Person]] = []
    for person in people:
        if person.id in strong_ids:
            continue
        kind = _tier4_kind(person.name_tokens, tokens)
        if kind:
            tier4.append((kind, person))

    file_hits = _file_name_hits(filename, people)
    strong = []
    seen: set[str] = set()
    for person in id_hits + exact_hits + reorder_hits:
        if person.id not in seen:
            seen.add(person.id)
            strong.append(person)

    if len(id_hits) > 1:
        return _decision("conflict", None, "student_id", REASON_SEVERAL, id_hits)

    if len(id_hits) == 1:
        chosen = id_hits[0]
        others = [person for person in strong if person.id != chosen.id]
        fuzzy_others = [person for _, person in tier4 if person.id != chosen.id]
        same_name_only = bool(others) and all(person.normalized_name == chosen.normalized_name for person in others)
        if others and not same_name_only:
            return _decision("conflict", 1, "student_id", REASON_ID_CONFLICT, [chosen, *others])
        if fuzzy_others:
            return _decision("conflict", 1, "student_id", REASON_ID_CONFLICT, [chosen, *fuzzy_others])
        if file_hits and any(person.id != chosen.id and person.normalized_name != chosen.normalized_name for person in file_hits):
            return _decision("conflict", 1, "student_id", REASON_ID_CONFLICT, [chosen, *file_hits])
        return _decision("auto_confirmed", 1, "student_id", REASON_ID, [chosen], recipient=chosen)

    if len(strong) > 1:
        return _decision("conflict", None, "exact_name", REASON_SEVERAL, strong)
    if len(strong) == 1 and tier4:
        return _decision(
            "conflict",
            2 if strong[0] in exact_hits else 3,
            "exact_name",
            REASON_SEVERAL,
            [strong[0], *[person for _, person in tier4]],
        )
    if file_hits and strong and any(person.id != strong[0].id for person in file_hits):
        return _decision("conflict", None, "file_name", REASON_SEVERAL, [strong[0], *file_hits])

    if len(exact_hits) == 1:
        return _decision("auto_confirmed", 2, "exact_name", REASON_NAME, exact_hits, recipient=exact_hits[0])
    if len(reorder_hits) == 1:
        return _decision("needs_confirmation", 3, "reordered_name", REASON_ORDER, reorder_hits)

    if len(tier4) > TIER4_MAX_CANDIDATES:
        return _decision("unresolved", 4, "possible_name", REASON_TOO_MANY, [])
    if tier4:
        tier4.sort(key=lambda item: (0 if item[0] == "middle" else 1, item[1].full_name))
        chosen = [person for _, person in tier4[:TIER4_MAX_CANDIDATES]]
        detail = "One middle name differs." if tier4[0][0] == "middle" else "The spelling is close."
        return _decision("possible", 4, "possible_name", REASON_POSSIBLE, chosen, detail=detail)

    if len(file_hits) == 1:
        return _decision("auto_confirmed", None, "file_name", REASON_FILE, file_hits, recipient=file_hits[0])
    if len(file_hits) > 1:
        return _decision("conflict", None, "file_name", REASON_SEVERAL, file_hits)
    suggestion = _file_name_suggestion(filename, people)
    if suggestion:
        return suggestion
    return _decision("unresolved", None, "none", REASON_NONE, [])
