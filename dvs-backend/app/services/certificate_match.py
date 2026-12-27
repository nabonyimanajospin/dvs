"""Pair certificate PDFs with people who are already registered.

A match is automatic only when the student ID agrees, or the name is the same
person after ignoring capitals, accents, punctuation and word order. A missing
middle name, a spelling difference, or two people with the same name waits for
a person. A certificate never creates a student.
"""

from __future__ import annotations

import hashlib
import io
import re
import unicodedata
from dataclasses import dataclass

DOCUMENT_TYPE_LABELS = {
    "DEG": "Degree",
    "TRN": "Transcript",
    "CRS": "Course certificate",
    "LIC": "Licence",
    "CRT": "Certificate",
}

_NAME_RE = re.compile(
    r"(?:student name|holder name|full name|name)\s*[:\-]\s*([^\W\d_](?:[^\W\d_]|[ .'\-]){1,80})",
    re.IGNORECASE,
)
_ID_LABEL_RE = re.compile(
    r"(?:student\s*(?:id|number|no\.?)|registration\s*(?:no\.?|number)|reg\.?\s*no\.?)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-/_]{2,40})",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class RegisteredPerson:
    student_number: str
    full_name: str
    email: str | None
    department: str | None
    id: str | None = None


@dataclass(frozen=True)
class CertificateFile:
    filename: str
    content: bytes
    text: str
    # True when no page of the PDF shows anything. Such a file can never be issued.
    empty: bool = False


def sha256_hex(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def extract_pdf_text(content: bytes) -> str:
    import pypdf

    reader = pypdf.PdfReader(io.BytesIO(content))
    chunks: list[str] = []
    for page in reader.pages[:8]:
        try:
            chunks.append(page.extract_text() or "")
        except Exception:
            continue
    return "\n".join(chunks)[:200_000]


def extract_pdf_texts(contents: list[bytes]) -> list[str]:
    """Read the text already stored in each PDF, in sandboxed worker processes.

    A scan or a file with no text layer returns an empty string, and so does a file that could not be read or took
    too long: that certificate stays unassigned until a person chooses the recipient. One such file no longer
    stops the others (the worker is restarted after it).
    """
    if not contents:
        return []
    from app.services.batch_text import extract_pdf_batch

    return [reading.get("text") or "" for reading in extract_pdf_batch(contents)]


def fold_text(value: str) -> str:
    stripped = unicodedata.normalize("NFD", value)
    stripped = "".join(ch for ch in stripped if unicodedata.category(ch) != "Mn")
    lowered = stripped.lower()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", lowered)
    return re.sub(r"\s+", " ", cleaned).strip()


def _tokens(value: str) -> list[str]:
    return [token for token in fold_text(value).split(" ") if len(token) > 1]


def _levenshtein(left: str, right: str) -> int:
    rows = len(left) + 1
    cols = len(right) + 1
    grid = [[0] * cols for _ in range(rows)]
    for row in range(rows):
        grid[row][0] = row
    for col in range(cols):
        grid[0][col] = col
    for row in range(1, rows):
        for col in range(1, cols):
            cost = 0 if left[row - 1] == right[col - 1] else 1
            grid[row][col] = min(
                grid[row - 1][col] + 1,
                grid[row][col - 1] + 1,
                grid[row - 1][col - 1] + cost,
            )
    return grid[len(left)][len(right)]


@dataclass(frozen=True)
class _PreparedName:
    folded: str
    tokens: list[str]
    sorted_tokens: list[str]
    token_set: frozenset


def _prepare_name(value: str) -> _PreparedName:
    folded = fold_text(value)
    tokens = [token for token in folded.split(" ") if len(token) > 1]
    return _PreparedName(folded, tokens, sorted(tokens), frozenset(tokens))


def _edit_distance_capped(left: str, right: str, cap: int) -> int:
    """The edit distance when it is at most ``cap``, otherwise ``cap + 1``. Gives up early on rows that cannot recover."""
    if left == right:
        return 0
    if abs(len(left) - len(right)) > cap:
        return cap + 1
    if len(left) > len(right):
        left, right = right, left
    previous = list(range(len(left) + 1))
    for row, right_char in enumerate(right, start=1):
        current = [row]
        row_best = row
        for column, left_char in enumerate(left, start=1):
            value = min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + (left_char != right_char))
            current.append(value)
            if value < row_best:
                row_best = value
        if row_best > cap:
            return cap + 1
        previous = current
    return previous[-1] if previous[-1] <= cap else cap + 1


def _closeness(distance: int, left: str, right: str) -> int:
    return max(0, round((1 - distance / max(len(left), len(right))) * 100))


def _compare_prepared(left: _PreparedName, right: _PreparedName, *, exact: bool) -> tuple[str, int | None, str]:
    """``compare_names`` on prepared names. With ``exact`` False a "different" verdict carries no confidence
    (None): working it out needs the full edit distance, which is only worth computing for the closest name."""
    if not left.folded or not right.folded:
        return "different", 0, "No name to compare."
    if left.folded == right.folded:
        return "same", 100, "The names are the same after ignoring capitals, accents and punctuation."
    left_tokens, right_tokens = left.tokens, right.tokens
    if left_tokens and left.sorted_tokens == right.sorted_tokens:
        return "same", 100, "The names use the same words in a different order."
    left_set, right_set = left.token_set, right.token_set
    if left_tokens and all(token in right_set for token in left_tokens) and len(left_tokens) < len(right_tokens):
        missing = [token for token in right_tokens if token not in left_set]
        return "partial", round(len(left_tokens) / len(right_tokens) * 100), (
            f"The certificate is missing {' '.join(missing)}. A shorter name is not the same person."
        )
    if right_tokens and all(token in left_set for token in right_tokens) and len(right_tokens) < len(left_tokens):
        extra = [token for token in left_tokens if token not in right_set]
        return "partial", round(len(right_tokens) / len(left_tokens) * 100), (
            f"The certificate includes {' '.join(extra)}, which is not part of the registered name."
        )
    if left_tokens and len(left_tokens) == len(right_tokens):
        distance = _edit_distance_capped(left.folded, right.folded, 2)
        if 0 < distance <= 2:
            confidence = min(94, _closeness(distance, left.folded, right.folded))
            return "typo", confidence, "The spelling is close, but it is not exact."
    if not exact:
        return "different", None, "The names do not agree."
    distance = _levenshtein(left.folded, right.folded)
    return "different", _closeness(distance, left.folded, right.folded), "The names do not agree."


def compare_names(left: str, right: str) -> tuple[str, int, str]:
    relation, confidence, reason = _compare_prepared(_prepare_name(left), _prepare_name(right), exact=True)
    return relation, int(confidence or 0), reason


def _best_closeness(extracted: _PreparedName, others: list[_PreparedName]) -> int:
    """The confidence of the closest name when none of them is the same or close: the highest closeness of all.

    Only a name that could beat the best so far is measured in full, which keeps this fast for a long register."""
    best = -1
    for other in others:
        if not extracted.folded or not other.folded:
            best = max(best, 0)
            continue
        longest = max(len(extracted.folded), len(other.folded))
        cap = longest if best < 0 else int(longest * (100 - best + 1) / 100) + 1
        distance = _edit_distance_capped(extracted.folded, other.folded, cap)
        if distance > cap:
            continue
        best = max(best, _closeness(distance, extracted.folded, other.folded))
    return max(best, 0)


def guess_document_type(text: str, filename: str) -> str:
    haystack = f"{text} {filename}".lower()
    if "degree" in haystack or "diploma" in haystack:
        return "DEG"
    if "transcript" in haystack:
        return "TRN"
    if "licence" in haystack or "license" in haystack:
        return "LIC"
    if "course" in haystack and "certificate" in haystack:
        return "CRS"
    if "certificate" in haystack or "completion" in haystack:
        return "CRT"
    return "CRT"


class _Register:
    """The registered people prepared once for a whole upload, so each certificate is not re-reading all of them."""

    def __init__(self, people: list[RegisteredPerson]) -> None:
        self.people = people
        self.names = [_prepare_name(person.full_name) for person in people]
        self.first_by_number: dict[str, RegisteredPerson] = {}
        self.by_length: dict[int, set[str]] = {}
        for person in people:
            self.first_by_number.setdefault(person.student_number.lower(), person)
            number = person.student_number.strip()
            if len(number) >= 4:
                self.by_length.setdefault(len(number), set()).add(number.upper())

    def numbers_in(self, haystack: str) -> set[str]:
        """The (upper-case) registered numbers that appear anywhere inside ``haystack``."""
        found: set[str] = set()
        for length, numbers in self.by_length.items():
            for start in range(len(haystack) - length + 1):
                piece = haystack[start : start + length]
                if piece in numbers:
                    found.add(piece)
        return found


def _register_of(people) -> _Register:
    return people if isinstance(people, _Register) else _Register(people)


def extract_fields(text: str, filename: str, people) -> dict:
    register = _register_of(people)
    names = []
    for match in _NAME_RE.finditer(text or ""):
        value = re.sub(r"\s+", " ", match.group(1)).strip(" .")
        if value:
            names.append(value)
    extracted_name = names[0] if names else None
    distinct = {fold_text(name) for name in names if fold_text(name)}
    student_number = _student_number_in_text(text, filename, register)
    # What the DOCUMENT itself says, apart from its file name. A match that rests only on the
    # file name is never certain: anyone can name a file after a student.
    in_document = bool(names) or bool(_student_number_in_text(text, "", register))
    if not extracted_name:
        extracted_name = _name_from_filename(filename, student_number)
    return {
        "in_document": in_document,
        "extracted_name": extracted_name,
        "student_number": student_number,
        "several_names": len(distinct) > 1,
        "names": names,
        "document_type": guess_document_type(text, filename),
    }


def _labeled_student_number(text: str) -> str | None:
    match = _ID_LABEL_RE.search(text or "")
    if not match:
        return None
    return match.group(1).strip()


def _student_number_in_text(text: str, filename: str, people) -> str | None:
    labeled = _labeled_student_number(text)
    if labeled:
        return labeled
    register = _register_of(people)
    found_upper = register.numbers_in(f"{text}\n{filename}".upper())
    found: list[str] = []
    for person in register.people:
        number = person.student_number.strip()
        if len(number) >= 4 and number.upper() in found_upper:
            found.append(number)
    found.sort(key=len, reverse=True)
    if len(found) == 1:
        return found[0]
    if len(found) > 1 and len(found[0]) > len(found[1]):
        return found[0]
    return None


def _name_from_filename(filename: str, student_number: str | None) -> str | None:
    stem = re.sub(r"\.[A-Za-z0-9]+$", "", filename)
    if student_number:
        stem = stem.replace(student_number, " ")
    stem = re.sub(r"[_\-]+", " ", stem)
    stem = re.sub(r"\b(transcript|degree|certificate|completion|diploma|document|pdf|copy|final|scan)\b", " ", stem, flags=re.IGNORECASE)
    stem = re.sub(r"\b\d+\b", " ", stem)
    words = [word for word in stem.split() if re.fullmatch(r"[A-Za-z][A-Za-z'\-]{1,}", word)]
    if len(words) >= 2:
        return " ".join(words)
    return None


def analyse_certificates(files: list[CertificateFile], people: list[RegisteredPerson]) -> list[dict]:
    register = _Register(people)
    seen_hash: dict[str, str] = {}
    preliminary: list[dict] = []
    for item in files:
        digest = sha256_hex(item.content)
        fields = extract_fields(item.text, item.filename, register)
        if item.empty:
            preliminary.append(_row(
                item, digest, fields, "empty-file", 0, None,
                "This PDF is blank: none of its pages shows any text, image or drawing. It cannot be issued.", [],
            ))
            continue
        if digest in seen_hash:
            preliminary.append(_row(item, digest, fields, "duplicate-file", 0, None, f"This file is identical to {seen_hash[digest]}.", []))
            continue
        seen_hash[digest] = item.filename
        preliminary.append(_decide_checked(item, digest, fields, register))

    taken: set[str] = set()
    decided: list[dict] = []
    for row in preliminary:
        if row["decision"] == "matched" and row["student_number"]:
            key = f"{row['student_number']}|{row['document_type']}"
            if key in taken:
                row = {
                    **row,
                    "decision": "already-has-certificate",
                    "reason": (
                        f"{row['student_name']} already has this type of certificate in this batch. "
                        "The same person can still receive a different type."
                    ),
                }
            else:
                taken.add(key)
        decided.append(row)
    return decided


def _decide_checked(item: CertificateFile, digest: str, fields: dict, register: _Register) -> dict:
    """Like ``_decide``, but a pairing supported only by the file name waits for a person to confirm."""
    row = _decide(item, digest, fields, register)
    if row["decision"] != "matched" or fields.get("in_document", True):
        return row
    person = next((p for p in register.people if p.student_number == row["student_number"]), None)
    if person is None:
        return row
    reason = (
        f"Only the file name points to {person.full_name}. The document itself shows no name or "
        "student ID, so please look at it and confirm the person."
    )
    return {**row, "decision": "review", "confidence": min(row["confidence"], 60), "reason": reason,
            "alternatives": [_alternative(person, 60, reason)]}


def _decide(item: CertificateFile, digest: str, fields: dict, register: _Register) -> dict:
    people = register.people
    if fields["several_names"]:
        return _row(item, digest, fields, "review", 0, None, f"Several names were found: {', '.join(fields['names'])}. Choose the recipient.", [])
    if not fields["extracted_name"] and not fields["student_number"]:
        return _row(item, digest, fields, "blank", 0, None, "No name and no student ID could be read. Choose a registered person.", [])

    by_id = register.first_by_number.get((fields["student_number"] or "").lower())
    if by_id:
        if not fields["extracted_name"]:
            return _row(item, digest, fields, "matched", 100, by_id, f"Matched by student ID {by_id.student_number}.", [])
        relation, confidence, reason = compare_names(fields["extracted_name"], by_id.full_name)
        if relation == "same":
            return _row(item, digest, fields, "matched", 100, by_id, f"Student ID {by_id.student_number} and the name both agree with {by_id.full_name}.", [])
        return _row(
            item, digest, fields, "review", confidence, by_id,
            f"The student ID belongs to {by_id.full_name}, but the name on the certificate does not agree. {reason}",
            [_alternative(by_id, confidence, reason)],
        )
    if fields["student_number"] and not by_id:
        return _row(item, digest, fields, "unmatched", 0, None, f"Student ID {fields['student_number']} is not on the register. A new person is not created from a certificate.", [])

    same: list[dict] = []
    possible: list[dict] = []
    others: list[_PreparedName] = []
    if fields["extracted_name"]:
        extracted = _prepare_name(fields["extracted_name"])
        for person, prepared in zip(people, register.names):
            relation, confidence, reason = _compare_prepared(extracted, prepared, exact=False)
            entry = {"person": person, "relation": relation, "confidence": confidence, "reason": reason}
            if relation == "same":
                same.append(entry)
            elif relation in {"typo", "partial"}:
                possible.append(entry)
            else:
                others.append(prepared)
        # Highest confidence first; people with equal confidence keep the register's order.
        possible.sort(key=lambda entry: entry["confidence"], reverse=True)
    if len(same) == 1:
        return _row(item, digest, fields, "matched", 100, same[0]["person"], same[0]["reason"], [])
    if len(same) > 1:
        return _row(
            item, digest, fields, "ambiguous", 100, None,
            "More than one registered person has this name. Choose the student ID.",
            [_alternative(entry["person"], 100, entry["reason"]) for entry in same],
        )
    if len(possible) == 1 or (len(possible) > 1 and possible[0]["confidence"] - possible[1]["confidence"] >= 15):
        best = possible[0]
        return _row(
            item, digest, fields, "review", best["confidence"], best["person"],
            f"Possible match: {best['person'].full_name}. {best['reason']}",
            [_alternative(best["person"], best["confidence"], best["reason"])],
        )
    if len(possible) > 1:
        return _row(
            item, digest, fields, "ambiguous", possible[0]["confidence"], None,
            "More than one registered name is close. Choose the person.",
            [_alternative(entry["person"], entry["confidence"], entry["reason"]) for entry in possible[:3]],
        )
    closest = _best_closeness(extracted, others) if fields["extracted_name"] else 0
    return _row(item, digest, fields, "unmatched", closest, None, "This name is not on the register. A new person is not created from a certificate.", [])


def unreadable_row(filename: str, content: bytes, reason: str, people: list[RegisteredPerson]) -> dict:
    """A file that could not be read (damaged, password-protected, not really a PDF). It is never matched."""
    item = CertificateFile(filename=filename, content=content, text="")
    fields = extract_fields("", filename, people)
    return _row(
        item, sha256_hex(content), fields, "unreadable", 0, None,
        f"This file could not be read: {reason} Open it, fix or re-save it, and upload it again.", [],
    )


def _alternative(person: RegisteredPerson, confidence: int, reason: str) -> dict:
    return {
        "student_number": person.student_number,
        "full_name": person.full_name,
        "email": person.email,
        "confidence": confidence,
        "reason": reason,
    }


def _row(item: CertificateFile, digest: str, fields: dict, decision: str, confidence: int, person: RegisteredPerson | None, reason: str, alternatives: list[dict]) -> dict:
    return {
        "filename": item.filename,
        "sha256": digest,
        "extracted_name": fields["extracted_name"],
        "extracted_student_number": fields["student_number"],
        "document_type": fields["document_type"],
        "document_type_label": DOCUMENT_TYPE_LABELS.get(fields["document_type"], fields["document_type"]),
        "decision": decision,
        "confidence": confidence,
        "student_number": person.student_number if person else None,
        "student_name": person.full_name if person else None,
        "student_email": person.email if person else None,
        "reason": reason,
        "alternatives": alternatives,
    }
