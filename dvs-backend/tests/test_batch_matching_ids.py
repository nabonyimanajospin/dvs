"""A student number is matched as written, even when one of its parts is a single letter or digit."""
import pytest

from app.services.batch_matching import RecipientView, match_certificate


def _person(person_id, name, number):
    return RecipientView(id=person_id, full_name=name, student_number=number)


@pytest.mark.parametrize("number,text", [
    ("A-123", "Certificate. Student ID: A-123. Signed"),
    ("A-123", "Certificate. Student ID: a 123 end"),
    ("B/2026/7", "Reg no B/2026/7 awarded"),
    ("S-1-2024", "number S-1-2024 on file"),
    ("RTB/2026/001", "Student ID RTB/2026/001"),
])
def test_a_student_number_with_a_one_character_part_still_matches(number, text):
    people = [_person("p1", "Aline Mukamana", number), _person("p2", "Eric Nshuti", "Z-999-88")]
    decision = match_certificate(text, "cert.pdf", people)
    assert decision.status == "auto_confirmed" and decision.method == "student_id" and decision.recipient_id == "p1"


def test_a_different_number_does_not_match():
    people = [_person("p1", "Aline Mukamana", "A-123")]
    decision = match_certificate("Student ID: A-124 awarded", "cert.pdf", people)
    assert decision.method != "student_id"


def test_names_still_ignore_single_letters_and_titles():
    people = [_person("p1", "Jean Claude Niyonzima", None)]
    decision = match_certificate("Awarded to Dr J. Jean Claude Niyonzima M. today", "c.pdf", people)
    assert decision.status == "auto_confirmed" and decision.method == "exact_name"
