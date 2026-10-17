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
    r"(?:student\s*(?:id|number|no\.?)|registration\s*(?:no\.?|number)|reg\.?\s*no\.?)\s*[:\-]\s*([A-Za-z0-9][A-Za-z0-9\-]{2,40})",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class RegisteredPerson:
    student_number: str
    full_name: str
    email: str | None
    department: str | None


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


def _extract_texts_worker(contents: list[bytes], result_queue) -> None:
    texts: list[str] = []
    for content in contents:
        try:
            texts.append(extract_pdf_text(content))
        except Exception:
            texts.append("")
    result_queue.put({"ok": True, "texts": texts})


def extract_pdf_texts(contents: list[bytes]) -> list[str]:
    """Read text already stored in each PDF, in one sandboxed process.

    A scan or a file with no text layer returns an empty string. That certificate
    stays unassigned until a person chooses the recipient.
    """
    if not contents:
        return []
    import multiprocessing
    import queue as stdlib_queue

    try:
        ctx = multiprocessing.get_context("spawn")
        result_queue = ctx.Queue()
        worker = ctx.Process(target=_extract_texts_worker, args=(contents, result_queue), daemon=True)
        worker.start()
        timeout = min(120, 15 + 2 * len(contents))
        try:
            result = result_queue.get(timeout=timeout)
        except stdlib_queue.Empty as exc:
            worker.kill()
            worker.join(timeout=2)
            raise TimeoutError("Reading the certificates took too long.") from exc
        finally:
            if worker.is_alive():
                worker.kill()
            worker.join(timeout=2)
        texts = result.get("texts") if isinstance(result, dict) else None
        if not isinstance(texts, list) or len(texts) != len(contents):
            return [""] * len(contents)
        return [text if isinstance(text, str) else "" for text in texts]
    except TimeoutError:
        raise
    except Exception:
        texts = []
        for content in contents:
            try:
                texts.append(extract_pdf_text(content))
            except Exception:
                texts.append("")
        return texts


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


def compare_names(left: str, right: str) -> tuple[str, int, str]:
    folded_left = fold_text(left)
    folded_right = fold_text(right)
    if not folded_left or not folded_right:
        return "different", 0, "No name to compare."
    if folded_left == folded_right:
        return "same", 100, "The names are the same after ignoring capitals, accents and punctuation."
    left_tokens = _tokens(left)
    right_tokens = _tokens(right)
    if left_tokens and sorted(left_tokens) == sorted(right_tokens):
        return "same", 100, "The names use the same words in a different order."
    left_set = set(left_tokens)
    right_set = set(right_tokens)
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
    distance = _levenshtein(folded_left, folded_right)
    if left_tokens and len(left_tokens) == len(right_tokens) and 0 < distance <= 2:
        confidence = min(94, round((1 - distance / max(len(folded_left), len(folded_right))) * 100))
        return "typo", confidence, "The spelling is close, but it is not exact."
    closeness = max(0, round((1 - distance / max(len(folded_left), len(folded_right))) * 100))
    return "different", closeness, "The names do not agree."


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


def extract_fields(text: str, filename: str, people: list[RegisteredPerson]) -> dict:
    names = []
    for match in _NAME_RE.finditer(text or ""):
        value = re.sub(r"\s+", " ", match.group(1)).strip(" .")
        if value:
            names.append(value)
    extracted_name = names[0] if names else None
    distinct = {fold_text(name) for name in names if fold_text(name)}
    student_number = _student_number_in_text(text, filename, people)
    # What the DOCUMENT itself says, apart from its file name. A match that rests only on the
    # file name is never certain: anyone can name a file after a student.
    in_document = bool(names) or bool(_student_number_in_text(text, "", people))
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


def _student_number_in_text(text: str, filename: str, people: list[RegisteredPerson]) -> str | None:
    labeled = _labeled_student_number(text)
    if labeled:
        return labeled
    haystack = f"{text}\n{filename}".upper()
    found: list[str] = []
    for person in people:
        number = person.student_number.strip()
        if len(number) >= 4 and number.upper() in haystack:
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
    seen_hash: dict[str, str] = {}
    preliminary: list[dict] = []
    for item in files:
        digest = sha256_hex(item.content)
        fields = extract_fields(item.text, item.filename, people)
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
        preliminary.append(_decide_checked(item, digest, fields, people))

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


def _decide_checked(item: CertificateFile, digest: str, fields: dict, people: list[RegisteredPerson]) -> dict:
    """Like ``_decide``, but a pairing supported only by the file name waits for a person to confirm."""
    row = _decide(item, digest, fields, people)
    if row["decision"] != "matched" or fields.get("in_document", True):
        return row
    person = next((p for p in people if p.student_number == row["student_number"]), None)
    if person is None:
        return row
    reason = (
        f"Only the file name points to {person.full_name}. The document itself shows no name or "
        "student ID, so please look at it and confirm the person."
    )
    return {**row, "decision": "review", "confidence": min(row["confidence"], 60), "reason": reason,
            "alternatives": [_alternative(person, 60, reason)]}


def _decide(item: CertificateFile, digest: str, fields: dict, people: list[RegisteredPerson]) -> dict:
    if fields["several_names"]:
        return _row(item, digest, fields, "review", 0, None, f"Several names were found: {', '.join(fields['names'])}. Choose the recipient.", [])
    if not fields["extracted_name"] and not fields["student_number"]:
        return _row(item, digest, fields, "blank", 0, None, "No name and no student ID could be read. Choose a registered person.", [])

    by_id = next((person for person in people if person.student_number.lower() == (fields["student_number"] or "").lower()), None)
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

    ranked = []
    if fields["extracted_name"]:
        ranked = sorted(
            ({"person": person, "relation": relation, "confidence": confidence, "reason": reason}
             for person in people
             for relation, confidence, reason in [compare_names(fields["extracted_name"], person.full_name)]),
            key=lambda item: item["confidence"],
            reverse=True,
        )
    same = [item for item in ranked if item["relation"] == "same"]
    if len(same) == 1:
        return _row(item, digest, fields, "matched", 100, same[0]["person"], same[0]["reason"], [])
    if len(same) > 1:
        return _row(
            item, digest, fields, "ambiguous", 100, None,
            "More than one registered person has this name. Choose the student ID.",
            [_alternative(item["person"], 100, item["reason"]) for item in same],
        )
    possible = [item for item in ranked if item["relation"] in {"typo", "partial"}]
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
            [_alternative(item["person"], item["confidence"], item["reason"]) for item in possible[:3]],
        )
    return _row(item, digest, fields, "unmatched", ranked[0]["confidence"] if ranked else 0, None, "This name is not on the register. A new person is not created from a certificate.", [])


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
