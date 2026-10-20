"""Matching must stay fast with a large register. These bounds are many times looser than today's speed, but far
tighter than the old behaviour (25 seconds for ONE certificate at 1,000 recipients), so they catch a regression
without being flaky on a slow machine."""
import random
import time

from app.services import certificate_match as legacy
from app.services.batch_matching import RecipientView, match_certificate, prepare_recipients

SYLLABLES = ["ka", "mu", "ri", "to", "na", "bi", "ru", "sha", "ge", "ni", "yo", "ha", "bo", "ze", "lu", "ma", "ine", "sa", "ndi", "ba"]


def _word(rng):
    return "".join(rng.choice(SYLLABLES) for _ in range(rng.randint(2, 3))).capitalize()


def test_one_certificate_against_a_thousand_recipients_takes_well_under_a_few_seconds():
    rng = random.Random(7)
    people = [RecipientView(id=str(i), full_name=" ".join(_word(rng) for _ in range(3)), student_number=f"RTB/2026/{i:05d}") for i in range(1000)]
    prepared = prepare_recipients(people)
    text = f"Certificate awarded to {people[500].full_name} " + " ".join(_word(rng).lower() for _ in range(2000))
    started = time.perf_counter()
    match_certificate(text, "cert.pdf", prepared)
    assert time.perf_counter() - started < 5.0


def test_preparing_a_thousand_recipients_is_cheap():
    rng = random.Random(8)
    people = [RecipientView(id=str(i), full_name=" ".join(_word(rng) for _ in range(3)), student_number=f"S{i:05d}") for i in range(1000)]
    started = time.perf_counter()
    prepare_recipients(people)
    assert time.perf_counter() - started < 2.0


def test_the_match_screen_handles_name_only_certificates_against_a_thousand_students_quickly():
    rng = random.Random(9)
    people = [legacy.RegisteredPerson(student_number=f"RTB-{i:05d}", full_name=" ".join(_word(rng) for _ in range(3)), email=None, department="CS") for i in range(1000)]
    files = []
    for n in range(20):
        text = f"Certificate of completion\nName: {people[(n * 37) % 1000].full_name}\n" + " ".join(_word(rng).lower() for _ in range(300))
        files.append(legacy.CertificateFile(filename=f"c{n}.pdf", content=text.encode(), text=text))
    started = time.perf_counter()
    rows = legacy.analyse_certificates(files, people)
    assert time.perf_counter() - started < 8.0  # it used to take about 16 seconds for these 20 files
    assert all(row["decision"] == "matched" for row in rows)
