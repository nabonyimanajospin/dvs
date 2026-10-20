"""Generating certificates from a template: nothing is silently changed, and every failure says why."""
import io
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pypdf
import pytest
from fastapi import HTTPException

from app.models.document_template import DocumentTemplate
from app.models.enums import InstitutionStatus, UserRole
from app.models.institution import Institution
from app.models.student import Student
from app.models.template_generation_job import TemplateGenerationJob
from app.models.user import User
from app.services import template_generation_service as service

NOW = datetime.now(timezone.utc).replace(tzinfo=None)
FIELDS = [
    {"name": "holder_name", "x": 100, "y": 200, "font": "Helvetica", "size": 24, "align": "left", "color": "#000000", "max_width": 300},
]


def _pdf(pages: int = 1) -> bytes:
    writer = pypdf.PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=595, height=842)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def _template(fields=None):
    return SimpleNamespace(fields=fields if fields is not None else FIELDS)


def _generate(row, *, pages=1, fields=None, db=None, actor=None):
    """Run one row with document creation captured instead of stored."""
    captured = {}

    def fake_create(**kwargs):
        captured.update(kwargs)
        captured["pdf"] = kwargs["source_file"].file.getvalue()
        return SimpleNamespace(public_document_id="TST-CRT-2026-000001")

    with patch.object(service, "create_document_record", side_effect=fake_create):
        outcome = service.generate_single_document(
            db or MagicMock(), actor or SimpleNamespace(institution_id=uuid.uuid4()), _template(fields), row, _pdf(pages),
        )
    return outcome, captured


GOOD = {"holder_name": "Aline Mukamana", "document_type": "CRT", "department": "Technology", "issue_year": "2026"}


# -- Nothing is silently changed -------------------------------------------------------------------------------

def test_a_good_row_is_generated_with_every_page_of_the_template():
    (public_id, ok, error), captured = _generate(GOOD, pages=3)
    assert (public_id, ok, error) == ("TST-CRT-2026-000001", True, "")
    assert len(pypdf.PdfReader(io.BytesIO(captured["pdf"])).pages) == 3  # the other pages are not dropped
    assert captured["holder_name"] == "Aline Mukamana" and captured["issue_year"] == 2026


def test_a_missing_holder_name_is_an_error_not_unknown():
    row = {k: v for k, v in GOOD.items() if k != "holder_name"}
    (_, ok, error), captured = _generate(row, fields=[])
    assert ok is False and "holder_name" in error and not captured


def test_a_student_name_column_still_counts_as_the_holder_name():
    row = {**GOOD, "student_name": "Eric Nshuti"}
    del row["holder_name"]
    (_, ok, _), captured = _generate(row, fields=[])
    assert ok is True and captured["holder_name"] == "Eric Nshuti"


@pytest.mark.parametrize("year", ["20x6", "26", "twenty", "2026.5", "-2026"])
def test_a_year_that_is_not_a_year_is_an_error_not_this_year(year):
    (_, ok, error), captured = _generate({**GOOD, "issue_year": year})
    assert ok is False and "issue_year" in error and not captured


def test_a_year_in_the_future_or_long_ago_is_refused_plainly():
    for year in ("2999", "1850"):
        (_, ok, error), _captured = _generate({**GOOD, "issue_year": year})
        assert ok is False and "issue_year" in error


def test_no_year_column_means_this_year():
    row = {k: v for k, v in GOOD.items() if k != "issue_year"}
    (_, ok, _), captured = _generate(row)
    assert ok is True and captured["issue_year"] == datetime.now(timezone.utc).year


def test_the_document_type_must_be_a_known_one():
    (_, ok, error), _c = _generate({**GOOD, "document_type": "XYZ"})
    assert ok is False and "document_type" in error
    (_, ok, error), _c = _generate({k: v for k, v in GOOD.items() if k != "document_type"})
    assert ok is False and "document_type" in error


# -- Text that does not fit, and a colour that is not a colour --------------------------------------------------------

def test_text_too_long_for_its_box_is_an_error_naming_the_field():
    long_name = "Aline " * 80
    (_, ok, error), _c = _generate({**GOOD, "holder_name": long_name})
    assert ok is False and "holder_name" in error and "fit" in error


def test_text_that_fits_after_shrinking_is_fine():
    (_, ok, _), _c = _generate({**GOOD, "holder_name": "A Rather Long Holder Name Indeed"})
    assert ok is True


def test_an_invalid_colour_on_the_template_names_the_field():
    bad = [{**FIELDS[0], "color": "not-a-colour"}]
    (_, ok, error), _c = _generate(GOOD, fields=bad)
    assert ok is False and "holder_name" in error and "colour" in error.lower()


def test_a_column_the_template_needs_but_the_csv_lacks_is_named():
    (_, ok, error), _c = _generate({k: v for k, v in GOOD.items() if k != "holder_name"}, fields=[{**FIELDS[0], "name": "honours"}])
    assert ok is False and "holder_name" in error or "honours" in error


# -- Linking the document to its holder -------------------------------------------------------------------------

def test_a_holder_email_is_kept_so_the_holder_can_reach_the_document():
    (_, ok, _), captured = _generate({**GOOD, "holder_email": "Aline@Example.com"})
    assert ok is True and captured["holder_email"] == "aline@example.com"


def test_an_invalid_holder_email_is_a_row_error():
    (_, ok, error), captured = _generate({**GOOD, "holder_email": "not an email"})
    assert ok is False and "holder_email" in error and not captured


def test_a_student_number_links_the_document_to_that_student(db):
    inst = Institution(name="Tpl University", code=f"TP{uuid.uuid4().hex[:4].upper()}", official_email="o@tpl.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    actor = User(email="a@tpl.test", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id, password_changed_at=NOW)
    db.add(actor)
    db.flush()
    student = Student(institution_id=inst.id, student_number="S-100", full_name="Aline Mukamana", created_by=actor.id)
    db.add(student)
    db.flush()

    (_, ok, _), captured = _generate({**GOOD, "student_number": "S-100"}, db=db, actor=actor)
    assert ok is True and captured["student_id"] == student.id

    (_, ok, error), _c = _generate({**GOOD, "student_number": "NOPE-1"}, db=db, actor=actor)
    assert ok is False and "NOPE-1" in error


# -- The reason is the real one -----------------------------------------------------------------------------------

@pytest.mark.parametrize("raised,expected", [
    (HTTPException(status_code=409, detail="An active document for this student already exists. Document ID: X"), "already exists"),
    (HTTPException(status_code=403, detail={"code": "TRIAL_EXPIRED_ISSUANCE_BLOCKED", "message": "You've reached the end of your free trial."}), "free trial"),
])
def test_a_refusal_from_issuing_is_reported_in_its_own_words(raised, expected):
    with patch.object(service, "create_document_record", side_effect=raised):
        _, ok, error = service.generate_single_document(MagicMock(), SimpleNamespace(institution_id=uuid.uuid4()), _template(), GOOD, _pdf())
    assert ok is False and expected in error


def test_an_unexpected_failure_gives_a_safe_message_and_leaks_nothing():
    with patch.object(service, "create_document_record", side_effect=RuntimeError("password=secret host=db")):
        _, ok, error = service.generate_single_document(MagicMock(), SimpleNamespace(institution_id=uuid.uuid4()), _template(), GOOD, _pdf())
    assert ok is False and "secret" not in error and error == "Document could not be generated."


# -- The job records which rows failed and why ---------------------------------------------------------------------

def test_the_job_keeps_the_reason_for_each_failed_row(db):
    inst = Institution(name="Job University", code=f"JB{uuid.uuid4().hex[:4].upper()}", official_email="o@job.test",
                       status=InstitutionStatus.approved, terms_agreed_at=NOW)
    db.add(inst)
    db.flush()
    actor = User(email="a@job.test", password_hash="x", role=UserRole.institution_admin, institution_id=inst.id, password_changed_at=NOW)
    db.add(actor)
    db.flush()
    template = DocumentTemplate(institution_id=inst.id, name="Template", template_file_url="t.pdf", fields=[])
    db.add(template)
    db.flush()
    job = TemplateGenerationJob(id=uuid.uuid4(), institution_id=inst.id, template_id=template.id, actor_user_id=actor.id, status="processing")
    db.add(job)
    db.flush()

    results = iter([("ID-1", True, ""), ("", False, "issue_year must be a four-digit year"), ("", False, "holder_name is required"), ("ID-4", True, "")])
    rows = [{"holder_name": f"P{i}"} for i in range(4)]
    with patch.object(service, "generate_single_document", side_effect=lambda *a, **k: next(results)):
        success, failed = service.generate_rows(db, actor, _template(), rows, b"%PDF", job.id, "bottom_right")

    assert (success, failed) == (2, 2)
    db.refresh(job)
    assert job.success_count == 2 and job.failed_count == 2
    assert job.row_errors == [
        {"row": 2, "error": "issue_year must be a four-digit year"},
        {"row": 3, "error": "holder_name is required"},
    ]
