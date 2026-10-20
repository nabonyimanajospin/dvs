"""The faster Match engine must give exactly the rows the original gave, apart from the one deliberate fix.

``reference_certificate_match`` is a frozen copy of the engine before it was sped up. Random registers and
certificates go through both and every row (decision, confidence, person, reason, alternatives) must be equal.
The one deliberate difference is that a labelled student ID may now contain "/" or "_", which is tested separately.
"""
import random

import pytest

from app.services import certificate_match as new
from tests import reference_certificate_match as old

FIRST = ["Jean", "Claude", "Marie", "Aline", "Eric", "Diane", "Paul", "Grace", "Joseph", "Ruth", "Samuel", "Anne", "Zoë", "José"]
LAST = ["Niyonzima", "Mukamana", "Habimana", "Ingabire", "Nshuti", "Kamali", "Mugisha", "Uwase", "Bizimana", "O'Brien", "Smith-Jones"]
FILLER = ["certificate", "of", "completion", "awarded", "to", "course", "date", "signed", "registrar", "dean", "university", "2026"]
TYPES = ["Degree", "Transcript", "Licence", "Course certificate", "Certificate of completion", "Diploma"]


def _name(rng):
    return " ".join([rng.choice(FIRST)] + ([rng.choice(FIRST)] if rng.random() < 0.4 else []) + [rng.choice(LAST)])


def _label_safe_number(rng):
    return rng.choice([f"A-{rng.randrange(100, 400)}", f"RTB-2026-{rng.randrange(1, 80):03d}", f"S{rng.randrange(1000, 1400)}"])


def _free_number(rng):
    return rng.choice([_label_safe_number(rng), f"RTB/2026/{rng.randrange(1, 80):03d}", f"2026/{rng.randrange(100, 400)}", "12"])


def _case(rng):
    people_data = []
    for _ in range(rng.randrange(1, 35)):
        people_data.append((_free_number(rng), _name(rng)))
    if rng.random() < 0.2:  # a repeated student number: two people can end up with the same one
        people_data.append((people_data[0][0], _name(rng)))

    files = []
    for index in range(rng.randrange(1, 7)):
        number, name = rng.choice(people_data)
        shown = name
        how = rng.choice(["exact", "exact", "reorder", "drop", "typo", "extra", "caps", "other", "two"])
        parts = shown.split()
        if how == "reorder" and len(parts) > 1:
            parts = list(reversed(parts))
        elif how == "drop" and len(parts) > 2:
            parts.pop(1)
        elif how == "typo":
            parts[0] = parts[0][:-1] if len(parts[0]) > 3 else parts[0] + "e"
        elif how == "extra":
            parts.insert(1, rng.choice(FIRST))
        elif how == "caps":
            parts = [p.upper() for p in parts]
        elif how == "other":
            parts = _name(rng).split()
        shown = " ".join(parts)
        lines = [rng.choice(TYPES), " ".join(rng.choice(FILLER) for _ in range(rng.randrange(0, 40)))]
        if how != "noname":
            lines.append(f"{rng.choice(['Name', 'Student name', 'Holder name', 'Full name'])}{rng.choice([':', ' -', ' :'])} {shown}")
        if how == "two":
            lines.append(f"Name: {_name(rng)}")
        label_style = rng.random()
        if label_style < 0.35:
            lines.append(f"Student ID: {_label_safe_number(rng) if rng.random() < 0.3 else 'A-' + str(rng.randrange(100, 400))}")
        elif label_style < 0.55 and "/" not in number:
            lines.append(f"Registration No: {number}")
        elif label_style < 0.75:
            lines.append(f"issued for {number}")  # the number appears without a label
        text = "\n".join(lines)
        filename = rng.choice([f"cert_{index}.pdf", f"{number.replace('/', '-')}.pdf", f"{shown.replace(' ', '_')}_transcript.pdf", f"scan {index}.pdf"])
        files.append((filename, text, rng.random() < 0.08, rng.random() < 0.1))
    return people_data, files


def _build(module, people_data, files):
    people = [module.RegisteredPerson(student_number=n, full_name=f, email=f"{i}@x.test", department="CS") for i, (n, f) in enumerate(people_data)]
    items = []
    seen_content = {}
    for filename, text, empty, duplicate in files:
        content = text.encode() if not duplicate or not seen_content else next(iter(seen_content.values()))
        seen_content.setdefault(filename, content)
        items.append(module.CertificateFile(filename=filename, content=content, text=text, empty=empty))
    return people, items


@pytest.mark.parametrize("seed", range(6))
def test_the_faster_engine_gives_the_same_rows_as_the_original(seed):
    rng = random.Random(7000 + seed)
    decisions = set()
    for _ in range(120):
        people_data, files = _case(rng)
        new_people, new_files = _build(new, people_data, files)
        old_people, old_files = _build(old, people_data, files)
        expected = old.analyse_certificates(old_files, old_people)
        got = new.analyse_certificates(new_files, new_people)
        assert got == expected, (people_data, files)
        decisions.update(row["decision"] for row in expected)
    assert len(decisions) >= 5, decisions


def test_the_generator_reaches_the_main_decisions():
    rng = random.Random(99)
    seen = set()
    for _ in range(300):
        people_data, files = _case(rng)
        people, items = _build(old, people_data, files)
        seen.update(row["decision"] for row in old.analyse_certificates(items, people))
    assert {"matched", "review", "unmatched", "ambiguous"} <= seen


@pytest.mark.parametrize("left,right", [
    ("Jean Claude Niyonzima", "Jean Claude Niyonzima"), ("JEAN CLAUDE NIYONZIMA", "jean claude niyonzima"),
    ("Niyonzima Jean Claude", "Jean Claude Niyonzima"), ("Jean Niyonzima", "Jean Claude Niyonzima"),
    ("Jean Claude Niyonzima", "Jean Niyonzima"), ("Jean Claude Niyonzima", "Jean Claude Niyonzimo"),
    ("Aline", "Alina"), ("", "Aline"), ("Zoë Smith-Jones", "Zoe Smith Jones"), ("Mary Ann", "Anne Marie"),
])
def test_comparing_two_names_is_unchanged(left, right):
    assert new.compare_names(left, right) == old.compare_names(left, right)


# -- The one deliberate fix: a labelled student ID may contain "/" or "_" ------------------------------------

def test_a_labelled_id_with_slashes_is_read_whole():
    person = new.RegisteredPerson(student_number="RTB/2026/00417", full_name="Aline Mukamana", email=None, department="CS")
    text = "Certificate of completion\nName: Aline Mukamana\nStudent ID: RTB/2026/00417\nSigned"
    row = new.analyse_certificates([new.CertificateFile("a.pdf", b"a", text)], [person])[0]
    assert row["extracted_student_number"] == "RTB/2026/00417"
    assert row["decision"] == "matched" and row["student_number"] == "RTB/2026/00417"


def test_underscores_in_a_labelled_id_are_kept_and_a_trailing_full_stop_is_not():
    assert new._labeled_student_number("Student number: ABC_123_45.") == "ABC_123_45"
    assert new._labeled_student_number("Reg no: 2026/044, issued") == "2026/044"
