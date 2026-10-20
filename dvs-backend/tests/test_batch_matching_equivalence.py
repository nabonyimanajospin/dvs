"""The fast matcher must decide exactly what the original, slower matcher decided.

``reference_batch_matching`` is a frozen copy of the matcher as it was before it was indexed. Thousands of random
recipient lists, certificate texts and file names are run through both, and every decision (status, tier, method,
reason, detail, chosen person, candidate list and its order) must be identical.
"""
import random

import pytest

from app.services.batch_matching import RecipientView, match_certificate, prepare_recipients
from tests.reference_batch_matching import RecipientView as RefRecipientView
from tests.reference_batch_matching import match_certificate as reference_match

VOCAB = [
    "jean", "claude", "pierre", "marie", "aline", "eric", "diane", "paul", "grace", "joseph", "uwase", "mukamana",
    "niyonzima", "habimana", "ingabire", "nshuti", "kamali", "mugisha", "uwera", "bizimana", "ndayisaba", "iradukunda",
    "ange", "olivier", "christine", "emmanuel", "ruth", "samuel", "alphonse", "beatrice", "john", "mary", "ann", "li",
    "de", "van", "josé", "françois", "zoë", "o'brien", "smith-jones", "anne-marie", "kayitesi", "gasana",
]
FILLER = [
    "certificate", "of", "completion", "this", "is", "to", "certify", "that", "has", "successfully", "completed", "the",
    "course", "awarded", "on", "registrar", "dean", "date", "signed", "university", "rwanda", "2026", "grade", "pass",
]
TITLES = ["Mr", "Mrs", "Dr", "Prof", "Ms"]


def _flat(decision):
    """Compare by value: the reference module defines its own MatchDecision class."""
    return (
        decision.status, decision.tier, decision.method, decision.reason, decision.detail,
        decision.recipient_id, tuple(decision.candidate_ids),
    )


def _accent(word: str, rng: random.Random) -> str:
    return word.upper() if rng.random() < 0.3 else word.capitalize()


def _misspell(word: str, rng: random.Random) -> str:
    if len(word) < 3:
        return word + "x"
    i = rng.randrange(len(word))
    kind = rng.choice(["drop", "swap", "add", "change"])
    if kind == "drop":
        return word[:i] + word[i + 1:]
    if kind == "add":
        return word[:i] + "z" + word[i:]
    if kind == "change":
        return word[:i] + "q" + word[i + 1:]
    j = min(i + 1, len(word) - 1)
    return word[:i] + word[j] + word[i] + word[j + 1:] if i != j else word


def _name_tokens(rng: random.Random) -> list[str]:
    return [rng.choice(VOCAB) for _ in range(rng.choice([1, 2, 2, 2, 3, 3, 4]))]


def _number(rng: random.Random) -> str | None:
    kind = rng.random()
    if kind < 0.3:
        return None
    if kind < 0.6:
        return f"RTB/{rng.choice([2024, 2025, 2026])}/{rng.randrange(1, 60):03d}"
    if kind < 0.9:
        return f"AB-{rng.randrange(100, 160)}"
    return "12"  # too short to be used for matching


# Student numbers with a one-character part (A-123) are matched by design now; see test_batch_matching_ids.py.
def _case(rng: random.Random):
    count = rng.randrange(1, 40)
    people = []
    for index in range(count):
        tokens = _name_tokens(rng)
        people.append({
            "id": f"p{index:03d}",
            "name": " ".join(_accent(t, rng) for t in tokens),
            "tokens": tokens,
            "number": _number(rng),
            "file": rng.choice([None, None, None, f"{rng.choice(VOCAB)}.pdf", "shared.pdf"]),
        })

    words: list[str] = []
    for _ in range(rng.randrange(0, 80)):
        words.append(rng.choice(FILLER + VOCAB[:6]))
    for _ in range(rng.choice([0, 1, 1, 1, 2, 3])):
        person = rng.choice(people)
        tokens = list(person["tokens"])
        how = rng.choice(["exact", "exact", "reorder", "drop", "extra", "typo", "title", "number", "partial", "noise"])
        if how == "reorder" and len(tokens) > 1:
            rng.shuffle(tokens)
        elif how == "drop" and len(tokens) > 2:
            tokens.pop(rng.randrange(len(tokens)))
        elif how == "partial" and len(tokens) > 1:
            tokens = tokens[: rng.randrange(1, len(tokens))]
        elif how == "extra":
            tokens.insert(rng.randrange(len(tokens) + 1), rng.choice(VOCAB))
        elif how == "typo":
            k = rng.randrange(len(tokens))
            tokens[k] = _misspell(tokens[k], rng)
        elif how == "title":
            tokens.insert(0, rng.choice(TITLES))
        elif how == "number" and person["number"]:
            tokens = [person["number"]]
        elif how == "noise":
            tokens = [rng.choice(VOCAB) for _ in range(rng.randrange(1, 4))]
        at = rng.randrange(len(words) + 1)
        words[at:at] = [(_accent(t, rng) if t not in TITLES else t) for t in tokens] if how != "number" else tokens
    text = " ".join(words)
    if rng.random() < 0.2:
        text = text.replace(" ", rng.choice([",  ", " - ", ".\n"]), rng.randrange(1, 4))

    pick = rng.random()
    person = rng.choice(people)
    if pick < 0.25:
        filename = "cert.pdf"
    elif pick < 0.45:
        filename = "_".join(person["tokens"]) + ".pdf"
    elif pick < 0.55 and person["number"]:
        filename = person["number"].replace("/", "-") + ".pdf"
    elif pick < 0.75 and person["file"]:
        filename = person["file"].upper()
    elif pick < 0.85:
        filename = "scan " + " ".join(person["tokens"][:1]) + ".pdf"
    else:
        filename = "shared.pdf"
    status = rng.choices(["readable", "no_text", "unreadable"], weights=[8, 1, 1])[0]
    return people, text, filename, status


def _views(people, factory):
    return [factory(id=p["id"], full_name=p["name"], student_number=p["number"], file_name=p["file"]) for p in people]


@pytest.mark.parametrize("seed", range(6))
def test_the_indexed_matcher_decides_exactly_like_the_original(seed):
    rng = random.Random(1000 + seed)
    outcomes = set()
    for _ in range(300):
        people, text, filename, status = _case(rng)
        new_views, old_views = _views(people, RecipientView), _views(people, RefRecipientView)
        expected = reference_match(text, filename, old_views, text_status=status)
        got = match_certificate(text, filename, new_views, text_status=status)
        assert _flat(got) == _flat(expected), (text, filename, status, [(p["name"], p["number"], p["file"]) for p in people])
        # Preparing the recipients once and reusing them (what a batch does) changes nothing.
        prepared = prepare_recipients(new_views)
        assert _flat(match_certificate(text, filename, prepared, text_status=status)) == _flat(expected)
        outcomes.add((expected.status, expected.method))
    assert len(outcomes) >= 6, f"the generator should exercise many different outcomes, saw {sorted(outcomes)}"


def test_the_generator_reaches_every_kind_of_decision():
    rng = random.Random(4242)
    statuses = set()
    methods = set()
    for _ in range(1500):
        people, text, filename, status = _case(rng)
        decision = reference_match(text, filename, _views(people, RefRecipientView), text_status=status)
        statuses.add(decision.status)
        methods.add(decision.method)
    assert {"auto_confirmed", "needs_confirmation", "possible", "conflict", "unresolved"} <= statuses
    assert {"student_id", "exact_name", "reordered_name", "possible_name", "file_name", "none"} <= methods
