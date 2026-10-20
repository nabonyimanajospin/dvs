"""Reverse match: search certificate text for the recipient list.

Names are normalized only for comparison. The original spelling is kept on the
recipient row. Nothing in this module writes to the database.

Call ``prepare_recipients`` once per batch and pass its result to ``match_certificate`` for every file.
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


@dataclass(frozen=True)
class PreparedRecipients:
    """A recipient list prepared once for a whole batch.

    Matching a file used to re-normalise every recipient and compare the file's text against every one of them,
    so one file took tens of seconds with a thousand recipients. Here each recipient is normalised once and
    indexed by the words in its name, its student number and its file name, so a file is only compared with the
    people who share a word with it. The decisions are identical (see tests/test_batch_matching_equivalence.py).
    """

    people: list[_Person]
    by_name_token: dict[str, list[int]]
    by_number_token: dict[str, list[int]]
    by_file_name: dict[str, list[int]]
    single_word_people: list[int]


def prepare_recipients(recipients) -> PreparedRecipients:
    """Normalise and index recipients. Passing an already prepared list returns it unchanged."""
    if isinstance(recipients, PreparedRecipients):
        return recipients
    people = [person for person in (_prepare(recipient) for recipient in recipients) if person is not None]
    by_name: dict[str, list[int]] = {}
    by_number: dict[str, list[int]] = {}
    by_file: dict[str, list[int]] = {}
    single: list[int] = []
    for index, person in enumerate(people):
        for token in dict.fromkeys(person.name_tokens):
            by_name.setdefault(token, []).append(index)
        for token in dict.fromkeys(person.number_tokens):
            by_number.setdefault(token, []).append(index)
        if person.file_name:
            by_file.setdefault(person.file_name, []).append(index)
        if len(person.name_tokens) == 1 and len(person.name_tokens[0]) >= TIER4_SINGLE_TOKEN_MIN_LEN:
            single.append(index)
    return PreparedRecipients(people, by_name, by_number, by_file, single)


class _TextIndex:
    """The words of one certificate and where each one appears."""

    __slots__ = ("tokens", "size", "positions", "_by_length")

    def __init__(self, tokens: list[str]) -> None:
        self.tokens = tokens
        self.size = len(tokens)
        positions: dict[str, list[int]] = {}
        for position, token in enumerate(tokens):
            positions.setdefault(token, []).append(position)
        self.positions = positions
        self._by_length: dict[int, list[str]] | None = None

    def contains(self, sequence: list[str]) -> bool:
        """Same answer as ``_contains_sequence(tokens, sequence)``, looking only where the first word appears."""
        width = len(sequence)
        if width == 0 or width > self.size:
            return False
        starts = self.positions.get(sequence[0])
        if not starts:
            return False
        tokens = self.tokens
        for start in starts:
            if start + width <= self.size and tokens[start : start + width] == sequence:
                return True
        return False

    def same_words(self, needle: list[str]) -> bool:
        """Same answer as ``_window_same_words(tokens, needle)``."""
        width = len(needle)
        if width < 2 or width > self.size:
            return False
        positions = self.positions
        if any(word not in positions for word in needle):
            return False
        needed = Counter(needle)
        tokens = self.tokens
        for anchor in positions[needle[0]]:
            for start in range(max(0, anchor - width + 1), min(anchor, self.size - width) + 1):
                if Counter(tokens[start : start + width]) == needed:
                    return True
        return False

    def words_of_length(self, length: int) -> list[str]:
        if self._by_length is None:
            grouped: dict[int, list[str]] = {}
            for word in self.positions:
                grouped.setdefault(len(word), []).append(word)
            self._by_length = grouped
        return self._by_length.get(length, [])


def _tier4_kind_indexed(person: list[str], index: _TextIndex) -> str | None:
    """Same answer as ``_tier4_kind(person, tokens)``, trying only the places a match could start."""
    if not person or not index.size:
        return None
    if len(person) == 1:
        word = person[0]
        if len(word) < TIER4_SINGLE_TOKEN_MIN_LEN:
            return None
        for length in range(len(word) - TIER4_MAX_EDIT, len(word) + TIER4_MAX_EDIT + 1):
            for token in index.words_of_length(length):
                distance = levenshtein(word, token)
                if token != word and 1 <= distance <= TIER4_MAX_EDIT:
                    return "spelling"
        return None

    width, size, tokens, positions = len(person), index.size, index.tokens, index.positions
    # Every kind of near match keeps at least one of the person's words exactly, in its place give or take one,
    # so a window that could match starts within one position of where that word sits in the person's name.
    starts: set[int] = set()
    for offset, word in enumerate(person):
        for position in positions.get(word, ()):
            base = position - offset
            starts.update((base - 1, base, base + 1))
    if not starts:
        return None
    ordered = sorted(starts)
    for start in ordered:
        if 0 <= start <= size - width - 1 and _one_extra(person, tokens[start : start + width + 1]):
            return "middle"
    if width >= TIER4_MIN_SHARED_TOKENS + 1:
        for start in ordered:
            if 0 <= start <= size - width + 1 and _one_missing(person, tokens[start : start + width - 1]):
                return "middle"
    for start in ordered:
        if 0 <= start <= size - width and _one_spelling_change(person, tokens[start : start + width]):
            return "spelling"
    return None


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


def _file_name_hits(filename: str, prepared: PreparedRecipients) -> list[_Person]:
    base = Path(filename or "").name.casefold()
    if not base:
        return []
    return [prepared.people[i] for i in prepared.by_file_name.get(base, ())]


def _file_name_suggestion(filename: str, prepared: PreparedRecipients) -> MatchDecision | None:
    """A student number or a full name written inside the file's own name, e.g. 2026-RTB-001.pdf.

    Scans and photos have no text to read, so the file name is often the only clue. It is
    never trusted on its own: one person is only ever suggested, for a human to confirm.
    """
    stem = normalize_text(Path(filename or "").stem)
    tokens = stem.split()
    if not tokens:
        return None
    people = prepared.people
    number_candidates = sorted({i for token in set(tokens) for i in prepared.by_number_token.get(token, ())})
    by_number = [
        people[i] for i in number_candidates
        if people[i].number_tokens and _contains_sequence(tokens, people[i].number_tokens)
    ]
    if by_number:
        if len(by_number) == 1:
            return _decision("needs_confirmation", None, "file_number", REASON_FILE_GUESS, by_number)
        return _decision("conflict", None, "file_number", REASON_SEVERAL, by_number)
    # Names need at least two words so a lone first name in a file name cannot pick someone.
    name_candidates = sorted({i for token in set(tokens) for i in prepared.by_name_token.get(token, ())})
    by_name = [
        people[i] for i in name_candidates
        if len(people[i].name_tokens) >= 2
        and (_contains_sequence(tokens, people[i].name_tokens) or _window_same_words(tokens, people[i].name_tokens))
    ]
    if len(by_name) == 1:
        return _decision("needs_confirmation", None, "file_name_person", REASON_FILE_GUESS, by_name)
    if len(by_name) > 1:
        return _decision("conflict", None, "file_name_person", REASON_SEVERAL, by_name)
    return None


def _scan_or_file(filename: str, prepared: PreparedRecipients, *, unreadable: bool) -> MatchDecision:
    hits = _file_name_hits(filename, prepared)
    if len(hits) == 1:
        return _decision("auto_confirmed", None, "file_name", REASON_FILE, hits, recipient=hits[0])
    if len(hits) > 1:
        return _decision("conflict", None, "file_name", REASON_SEVERAL, hits)
    suggestion = _file_name_suggestion(filename, prepared)
    if suggestion:
        return suggestion
    if unreadable:
        return _decision("unresolved", None, "unreadable", REASON_UNREADABLE, [])
    return _decision("unresolved", None, "no_text", REASON_SCAN, [])


def match_certificate(
    text: str,
    filename: str,
    recipients,
    *,
    text_status: str = "readable",
) -> MatchDecision:
    """Decide who a certificate belongs to.

    ``recipients`` is a list of RecipientView, or the result of ``prepare_recipients`` (do that once per batch
    and pass it for every file: it is what makes a thousand-recipient batch fast).
    """
    prepared = prepare_recipients(recipients)
    people = prepared.people
    if text_status == "unreadable":
        return _scan_or_file(filename, prepared, unreadable=True)
    tokens = name_tokens(text or "")
    if text_status == "no_text" or not tokens:
        return _scan_or_file(filename, prepared, unreadable=False)

    index = _TextIndex(tokens)
    # A student number is read from every word of the certificate, including one-letter and one-digit parts
    # ("A-123", "B/2026/7"). Names ignore those short words, so they use the filtered list above.
    id_index = _TextIndex(normalize_text(text or "").split()) if prepared.by_number_token else index
    # Only people who share a word (or a student number part) with this certificate can match it, apart from
    # one-word names, which are looked at for spelling differences against every word of the text.
    candidate_set: set[int] = set(prepared.single_word_people)
    for word in index.positions:
        candidate_set.update(prepared.by_name_token.get(word, ()))
    for word in id_index.positions:
        candidate_set.update(prepared.by_number_token.get(word, ()))
    candidates = [people[i] for i in sorted(candidate_set)]

    id_hits = [person for person in candidates if person.number_tokens and id_index.contains(person.number_tokens)]
    exact_hits = [person for person in candidates if index.contains(person.name_tokens)]
    exact_ids = {person.id for person in exact_hits}
    reorder_hits = [
        person
        for person in candidates
        if person.id not in exact_ids and index.same_words(person.name_tokens)
    ]
    strong_ids = {person.id for person in id_hits + exact_hits + reorder_hits}
    tier4: list[tuple[str, _Person]] = []
    for person in candidates:
        if person.id in strong_ids:
            continue
        kind = _tier4_kind_indexed(person.name_tokens, index)
        if kind:
            tier4.append((kind, person))

    file_hits = _file_name_hits(filename, prepared)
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
        chosen_people = [person for _, person in tier4[:TIER4_MAX_CANDIDATES]]
        detail = "One middle name differs." if tier4[0][0] == "middle" else "The spelling is close."
        return _decision("possible", 4, "possible_name", REASON_POSSIBLE, chosen_people, detail=detail)

    if len(file_hits) == 1:
        return _decision("auto_confirmed", None, "file_name", REASON_FILE, file_hits, recipient=file_hits[0])
    if len(file_hits) > 1:
        return _decision("conflict", None, "file_name", REASON_SEVERAL, file_hits)
    suggestion = _file_name_suggestion(filename, prepared)
    if suggestion:
        return suggestion
    return _decision("unresolved", None, "none", REASON_NONE, [])
