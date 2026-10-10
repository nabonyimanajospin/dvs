"""Read a recipient list. This module never inserts a student."""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, field
from datetime import datetime, timezone

from app.services.batch_limits import BATCH_MAX_RECIPIENTS
from app.services.batch_matching import name_tokens, normalize_text
from app.services.batch_zip import display_filename
from app.services.bulk_document_service import ALLOWED_DOCUMENT_TYPES, sanitize_csv_cell

_NAME_KEYS = ("full_name", "holder_name", "name")
_NUMBER_KEYS = ("student_number", "student_id", "student_no")
_EMAIL_KEYS = ("email", "holder_email")
_PROGRAMME_KEYS = ("programme", "program")
_DEPARTMENT_KEYS = ("department",)
_GRADE_KEYS = ("grade_class", "grade")
_YEAR_KEYS = ("issue_year",)
_FILE_KEYS = ("file_name", "pdf_filename")
_TYPE_KEYS = ("document_type",)
_EVIDENCE_KEYS = ("evidence_type",)
_EVIDENCE_VALUES = {
    "full_transcript",
    "training_record",
    "completion",
    "attendance",
    "membership",
    "clearance",
    "none",
}


@dataclass
class ExistingStudent:
    id: str
    student_number: str
    full_name: str
    email: str | None = None
    department: str | None = None


@dataclass
class RecipientDraft:
    full_name: str
    normalized_name: str
    student_number: str | None = None
    email: str | None = None
    programme: str | None = None
    department: str | None = None
    grade_class: str | None = None
    issue_year: int | None = None
    document_type: str | None = None
    evidence_type: str | None = None
    file_name: str | None = None
    source: str = "csv"
    source_line: int | None = None
    conflict_code: str | None = None
    conflict_detail: str | None = None
    recognized_student_id: str | None = None
    warnings: list[str] = field(default_factory=list)


@dataclass
class LineProblem:
    line: int
    code: str
    message: str


def _cell(row: dict[str, str], keys: tuple[str, ...]) -> str:
    for key in keys:
        value = (row.get(key) or "").strip()
        if value:
            return sanitize_csv_cell(value)
    return ""


def decode_recipient_csv(raw: bytes) -> tuple[str, str | None]:
    try:
        return raw.decode("utf-8-sig"), None
    except UnicodeDecodeError:
        pass
    try:
        return raw.decode("cp1252"), "The file was not UTF-8. It was read as Windows text."
    except UnicodeDecodeError as exc:
        raise ValueError("This file is not valid text. Save it as UTF-8 and upload it again.") from exc


def _header_map(fieldnames: list[str] | None) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for name in fieldnames or []:
        key = (name or "").strip().lstrip("\ufeff").casefold().replace(" ", "_")
        if key:
            mapping[key] = name
    return mapping


def parse_recipient_csv(raw: bytes) -> tuple[list[RecipientDraft], list[LineProblem], str | None]:
    text, notice = decode_recipient_csv(raw)
    sample = text[:2000]
    delimiter = ";" if sample.count(";") > sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    header = _header_map(reader.fieldnames)
    if not any(key in header for key in _NAME_KEYS):
        return [], [LineProblem(1, "header", "The file needs a full_name column.")], notice

    drafts: list[RecipientDraft] = []
    problems: list[LineProblem] = []
    current_year = datetime.now(timezone.utc).year
    for offset, raw_row in enumerate(reader, start=2):
        if offset - 1 > BATCH_MAX_RECIPIENTS:
            problems.append(LineProblem(offset, "too_many", f"A batch can list {BATCH_MAX_RECIPIENTS} recipients."))
            break
        row = {key: (raw_row.get(original) or "") for key, original in header.items()}
        if not any((value or "").strip() for value in row.values()):
            continue
        name = _cell(row, _NAME_KEYS)
        tokens = name_tokens(name)
        if not tokens:
            problems.append(LineProblem(offset, "empty_name", "This row has no name."))
            continue
        number = _cell(row, _NUMBER_KEYS) or None
        email = _cell(row, _EMAIL_KEYS) or None
        if email and ("@" not in email or "." not in email.split("@")[-1]):
            problems.append(LineProblem(offset, "email", f"The email on line {offset} is not valid."))
            continue
        year_text = _cell(row, _YEAR_KEYS)
        issue_year = None
        if year_text:
            if not year_text.isdigit() or not 1900 <= int(year_text) <= current_year:
                problems.append(LineProblem(offset, "issue_year", f"The issue year on line {offset} is not valid."))
                continue
            issue_year = int(year_text)
        document_type = _cell(row, _TYPE_KEYS).upper() or None
        if document_type and document_type not in ALLOWED_DOCUMENT_TYPES:
            problems.append(LineProblem(offset, "document_type", f"The certificate type on line {offset} is not valid."))
            continue
        evidence = _cell(row, _EVIDENCE_KEYS) or None
        if evidence and evidence not in _EVIDENCE_VALUES:
            problems.append(LineProblem(offset, "evidence_type", f"The evidence type on line {offset} is not valid."))
            continue
        file_name = _cell(row, _FILE_KEYS)
        drafts.append(
            RecipientDraft(
                full_name=name[:200],
                normalized_name=" ".join(tokens)[:200],
                student_number=number[:80] if number else None,
                email=email[:200] if email else None,
                programme=(_cell(row, _PROGRAMME_KEYS) or None),
                department=(_cell(row, _DEPARTMENT_KEYS) or None),
                grade_class=(_cell(row, _GRADE_KEYS) or None),
                issue_year=issue_year,
                document_type=document_type,
                evidence_type=evidence,
                file_name=display_filename(file_name) if file_name else None,
                source="csv",
                source_line=offset,
            )
        )
    return drafts, problems, notice


def classify_recipients(drafts: list[RecipientDraft], existing: list[ExistingStudent]) -> list[LineProblem]:
    """Mark conflicts. Does not create or update student rows."""
    problems: list[LineProblem] = []
    by_number: dict[str, ExistingStudent] = {}
    for student in existing:
        key = normalize_text(student.student_number)
        if key:
            by_number[key] = student
    seen_numbers: dict[str, RecipientDraft] = {}
    for draft in drafts:
        if draft.source != "csv":
            continue
        number_key = normalize_text(draft.student_number or "")
        if number_key and number_key in seen_numbers:
            draft.conflict_code = "duplicate_number"
            draft.conflict_detail = f"Student number {draft.student_number} is already on line {seen_numbers[number_key].source_line}."
            draft.recognized_student_id = None
            problems.append(LineProblem(draft.source_line or 0, "duplicate_number", draft.conflict_detail))
            continue
        if number_key:
            seen_numbers[number_key] = draft
        student = by_number.get(number_key) if number_key else None
        if student is None:
            continue
        if name_tokens(student.full_name) == name_tokens(draft.full_name):
            draft.recognized_student_id = student.id
            draft.conflict_code = None
            if not draft.email and student.email:
                draft.email = student.email
            if not draft.department and student.department:
                draft.department = student.department
            continue
        draft.recognized_student_id = None
        draft.conflict_code = "same_number_different_name"
        draft.conflict_detail = (
            f"Student number {draft.student_number} belongs to {student.full_name}. "
            f"This row says {draft.full_name}. No student was created or linked."
        )
        problems.append(LineProblem(draft.source_line or 0, draft.conflict_code, draft.conflict_detail))
    return problems
