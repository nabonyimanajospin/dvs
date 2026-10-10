"""Reverse-match rules. These tests do not use the database fixture."""

import io
import random

from app.services.batch_matching import (
    REASON_FILE,
    REASON_FILE_GUESS,
    REASON_ID,
    REASON_ID_CONFLICT,
    REASON_NAME,
    REASON_NONE,
    REASON_ORDER,
    REASON_POSSIBLE,
    REASON_SCAN,
    REASON_SEVERAL,
    RecipientView,
    match_certificate,
    name_tokens,
)
from app.services.batch_text import _read_one_pdf
from app.services.document_service import create_document_record
from app.core.billing_config import DEFAULT_TRIAL_DOC_QUOTA
from app.services.batch_limits import BATCH_ENTITLED_PLAN_SLUGS, plan_allows_batches
from app.services.billing_service import DEFAULT_PLANS
import inspect


def person(pid, name, number=None, file_name=None):
    return RecipientView(id=pid, full_name=name, student_number=number, file_name=file_name)


def test_hyphen_and_case_are_an_exact_name():
    decision = match_certificate("JEAN-CLAUDE NIYONZIMA", "a.pdf", [person("1", "Jean Claude Niyonzima")])
    assert decision.status == "auto_confirmed"
    assert decision.tier == 2
    assert decision.reason == REASON_NAME


def test_short_name_inside_a_longer_name_is_only_tier_4():
    decision = match_certificate("Jean Claude Niyonzima", "a.pdf", [person("1", "Jean Niyonzima")])
    assert decision.status == "possible"
    assert decision.tier == 4
    assert decision.reason == REASON_POSSIBLE
    assert decision.recipient_id is None


def test_longer_registered_name_is_not_auto_matched_to_a_shorter_line():
    decision = match_certificate("Jean Niyonzima", "a.pdf", [person("1", "Jean Claude Niyonzima")])
    assert decision.status == "possible"
    assert decision.tier == 4
    assert decision.recipient_id is None


def test_both_the_short_and_long_name_need_a_person():
    decision = match_certificate(
        "Jean Claude Niyonzima",
        "a.pdf",
        [person("long", "Jean Claude Niyonzima"), person("short", "Jean Niyonzima")],
    )
    assert decision.status == "conflict"
    assert decision.reason == REASON_SEVERAL
    assert decision.recipient_id is None


def test_reordered_words_need_confirmation():
    decision = match_certificate("Niyonzima John", "a.pdf", [person("1", "John Niyonzima")])
    assert decision.status == "needs_confirmation"
    assert decision.tier == 3
    assert decision.reason == REASON_ORDER


def test_accents_match_exactly():
    decision = match_certificate("Mukamana Zénaïde", "a.pdf", [person("1", "Mukamana Zenaide")])
    assert decision.status == "auto_confirmed"
    assert decision.tier == 2
    assert decision.reason == REASON_NAME


def test_two_people_with_the_same_name_are_not_automatic():
    decision = match_certificate(
        "Eric Uwase",
        "a.pdf",
        [person("a", "Eric Uwase", "STU-0001"), person("b", "Eric Uwase", "STU-0002")],
    )
    assert decision.status == "conflict"
    assert decision.recipient_id is None


def test_student_id_resolves_two_people_with_the_same_name():
    decision = match_certificate(
        "Eric Uwase STU-0002",
        "a.pdf",
        [person("a", "Eric Uwase", "STU-0001"), person("b", "Eric Uwase", "STU-0002")],
    )
    assert decision.status == "auto_confirmed"
    assert decision.tier == 1
    assert decision.recipient_id == "b"
    assert decision.reason == REASON_ID


def test_id_and_a_different_name_conflict():
    decision = match_certificate(
        "STU-0001 Aline Uwase",
        "a.pdf",
        [person("a", "Jean Claude Niyonzima", "STU-0001"), person("b", "Aline Uwase", "STU-0002")],
    )
    assert decision.status == "conflict"
    assert decision.reason == REASON_ID_CONFLICT


def test_scanned_file_is_not_assigned():
    decision = match_certificate("", "scan.pdf", [person("1", "Aline Uwase")], text_status="no_text")
    assert decision.status == "unresolved"
    assert decision.reason == REASON_SCAN
    assert decision.reason == "No readable text (scanned or flattened)"


def test_blank_certificate_with_text_finds_no_registered_person():
    decision = match_certificate(
        "Certificate of completion. This page is intentionally blank.",
        "blank.pdf",
        [person("1", "Aline Uwase", "STU-0001")],
    )
    assert decision.status == "unresolved"
    assert decision.reason == REASON_NONE
    assert decision.reason == "No registered person found in this file."


def test_signatory_who_is_also_on_the_recipient_list_is_a_conflict():
    decision = match_certificate(
        "Awarded to Alice Mukamana. Signed by Eric Habimana",
        "cert.pdf",
        [person("holder", "Alice Mukamana", "STU-0001"), person("signatory", "Eric Habimana", "STU-0099")],
    )
    assert decision.status == "conflict"
    assert decision.reason == REASON_SEVERAL
    assert set(decision.candidate_ids) == {"holder", "signatory"}
    assert decision.recipient_id is None


def test_unknown_name_does_not_create_a_person():
    decision = match_certificate("Patrick Mugisha", "a.pdf", [person("1", "Aline Uwase")])
    assert decision.status == "unresolved"
    assert decision.reason == REASON_NONE
    assert decision.candidate_ids == []


def test_name_split_across_lines_is_exact():
    decision = match_certificate("Jean\nClaude Niyonzima", "a.pdf", [person("1", "Jean Claude Niyonzima")])
    assert decision.status == "auto_confirmed"
    assert decision.tier == 2
    assert name_tokens("Jean\nClaude Niyonzima") == ["jean", "claude", "niyonzima"]


def test_file_name_matches_a_blank_certificate():
    decision = match_certificate("", "Aline.pdf", [person("1", "Aline Uwase", file_name="aline.pdf")], text_status="no_text")
    assert decision.status == "auto_confirmed"
    assert decision.reason == REASON_FILE


def test_close_spelling_is_tier_4_not_automatic():
    decision = match_certificate("Aline Mukamna", "a.pdf", [person("1", "Aline Mukamana")])
    assert decision.status == "possible"
    assert decision.tier == 4
    assert decision.recipient_id is None


def test_matcher_never_auto_confirms_more_than_one_candidate():
    rng = random.Random(4)
    first = ["Aline", "Jean", "Eric", "Patrick", "Zenaide", "Mukamana", "Claude", "Uwase"]
    last = ["Uwase", "Niyonzima", "Mugisha", "Keza", "Habimana", "Ingabire"]
    for round_index in range(200):
        people = []
        for index in range(rng.randint(1, 6)):
            name = f"{rng.choice(first)} {rng.choice(last)}"
            if rng.random() < 0.3:
                name = f"{name.split()[0]} {rng.choice(first)} {name.split()[-1]}"
            people.append(
                person(
                    f"{round_index}-{index}",
                    name,
                    f"STU-{index:04d}" if rng.random() < 0.7 else None,
                )
            )
        chunks = []
        for entry in people:
            if rng.random() < 0.5:
                tokens = name_tokens(entry.full_name)
                if rng.random() < 0.3:
                    rng.shuffle(tokens)
                chunks.extend(tokens)
        decision = match_certificate(" ".join(chunks), "file.pdf", people)
        if decision.status == "auto_confirmed":
            assert len(decision.candidate_ids) == 1
            assert decision.recipient_id == decision.candidate_ids[0]
    print("PROPERTY never auto-confirm with more than one candidate: 200 rounds, auto-confirms kept a single candidate")


def test_line_split_pdf_text_reaches_an_exact_match():
    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    sheet = canvas.Canvas(buffer)
    sheet.drawString(72, 720, "Jean")
    sheet.drawString(72, 700, "Claude Niyonzima")
    sheet.save()
    reading = _read_one_pdf(buffer.getvalue())
    assert reading["text_status"] == "readable"
    decision = match_certificate(
        reading["text"],
        "split.pdf",
        [person("1", "Jean Claude Niyonzima")],
        text_status=reading["text_status"],
    )
    assert decision.status == "auto_confirmed"
    assert decision.tier == 2
    assert decision.reason == REASON_NAME


def test_create_document_record_required_fields_and_plan_catalog():
    params = inspect.signature(create_document_record).parameters
    for name in ("holder_name", "document_type", "department", "issue_year", "grade_class"):
        assert name in params
    assert params["evidence_type"].default == "full_transcript"
    free = next(plan for plan in DEFAULT_PLANS if plan["slug"] == "free")
    starter = next(plan for plan in DEFAULT_PLANS if plan["slug"] == "starter")
    assert free["document_limit_monthly"] == 150
    assert starter["document_limit_monthly"] == 100
    assert DEFAULT_TRIAL_DOC_QUOTA == 150
    assert BATCH_ENTITLED_PLAN_SLUGS == frozenset({"free", "starter", "growth", "institutional"})
    assert plan_allows_batches("free") and plan_allows_batches("starter")
    assert plan_allows_batches(None) is True
    assert plan_allows_batches("legacy") is False


def test_sample_pdfs_are_reported_when_the_folder_arrives():
    from pathlib import Path

    folder = Path(__file__).resolve().parents[0] / "fixtures" / "batch_samples"
    pdfs = sorted(folder.glob("*.pdf")) if folder.is_dir() else []
    if not pdfs:
        print("SAMPLE_PDFS tests/fixtures/batch_samples has no certificate PDFs yet")
        return
    recipients = []
    csv_path = folder / "recipients.csv"
    if csv_path.is_file():
        from app.services.batch_recipients import parse_recipient_csv

        drafts, _problems, _notice = parse_recipient_csv(csv_path.read_bytes())
        recipients = [person(str(index), draft.full_name, draft.student_number) for index, draft in enumerate(drafts, start=1)]
    for pdf in pdfs:
        reading = _read_one_pdf(pdf.read_bytes())
        decision = match_certificate(reading["text"], pdf.name, recipients, text_status=reading["text_status"])
        print("SAMPLE", pdf.name, reading["text_status"], decision.status, decision.reason)


def test_titles_do_not_block_an_exact_name():
    decision = match_certificate("Dr. Jean Claude Niyonzima", "a.pdf", [person("1", "Jean Claude Niyonzima")])
    assert decision.tier == 2
    assert decision.status == "auto_confirmed"


# ── the file's own name as a clue (scans and photos have no text to read) ─────────

def test_student_number_in_the_file_name_suggests_that_person_for_a_scan():
    people = [person("1", "Alice Mukamana", "2026-RTB-001"), person("2", "Bob Habimana", "2026-RTB-002")]
    decision = match_certificate("", "2026-RTB-002.pdf", people, text_status="no_text")
    assert decision.status == "needs_confirmation"  # never automatic
    assert decision.candidate_ids == ["2"]
    assert decision.reason == REASON_FILE_GUESS
    assert decision.recipient_id is None


def test_full_name_in_the_file_name_suggests_that_person_even_when_reordered():
    people = [person("1", "Alice Mukamana"), person("2", "Bob Habimana")]
    for name in ("Alice_Mukamana_certificate.pdf", "mukamana-alice scan.jpg"):
        decision = match_certificate("", name, people, text_status="no_text")
        assert (decision.status, decision.candidate_ids) == ("needs_confirmation", ["1"]), name


def test_a_lone_first_name_in_a_file_name_picks_nobody():
    people = [person("1", "Alice Mukamana"), person("2", "Alice Uwase")]
    decision = match_certificate("", "alice.pdf", people, text_status="no_text")
    assert decision.status == "unresolved"


def test_two_people_fitting_one_file_name_is_a_conflict():
    people = [person("1", "Alice Mukamana", "2026-RTB-001"), person("2", "Zed Other", "2026-RTB-001")]
    decision = match_certificate("", "2026-RTB-001.pdf", people, text_status="no_text")
    assert decision.status == "conflict"


def test_the_file_name_clue_also_helps_when_the_text_names_nobody():
    people = [person("1", "Alice Mukamana", "2026-RTB-001")]
    decision = match_certificate("Certificate of completion, awarded with pride", "2026-RTB-001.pdf", people)
    assert (decision.status, decision.candidate_ids) == ("needs_confirmation", ["1"])


def test_a_clear_match_in_the_text_is_not_overridden_by_the_file_name():
    people = [person("1", "Alice Mukamana", "2026-RTB-001"), person("2", "Bob Habimana", "2026-RTB-002")]
    decision = match_certificate("Awarded to Alice Mukamana", "2026-RTB-002.pdf", people)
    assert (decision.status, decision.recipient_id) == ("auto_confirmed", "1")


def test_an_unrelated_file_name_is_still_unresolved():
    decision = match_certificate("", "IMG_20261010_0001.jpg", [person("1", "Alice Mukamana", "2026-RTB-001")], text_status="no_text")
    assert decision.status == "unresolved"
