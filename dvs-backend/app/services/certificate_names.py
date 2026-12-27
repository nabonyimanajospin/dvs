"""Find who a certificate was written for when it does not say "Name: ...".

Most certificates read "This is to certify that Aline Mukamana has completed ...". The name after such words is
the holder's, so it is handed to the matching rules as if it had a label. A registered name standing anywhere
else on the page is only ever a suggestion: it may be the person who signed.
"""

from __future__ import annotations

import re

from app.services.batch_matching import RecipientView, match_certificate
from app.services.certificate_match import _NAME_RE, RegisteredPerson, _alternative, fold_text

_GIVEN_TO = re.compile(
    r"\b(?:certif(?:y|ies|ied)\s+that"
    r"|(?:awarded|presented|granted|conferred|given|issued)\s+(?:to|upon)"
    r"|certifi(?:e|ent|ons)\s+que"
    r"|(?:d[ée]cern[ée]e?|attribu[ée]e?|d[ée]livr[ée]e?)\s+[àa])(?=\W)",
    re.IGNORECASE,
)
# "Course name: Welding" is not a person.
_OTHER_NAME = re.compile(
    r"\b(course|programme|program|module|subject|school|college|university|institution|institute|centre|center"
    r"|company|employer|project|trade|sector|district|father'?s?|mother'?s?|guardian'?s?)(\s+)name\b",
    re.IGNORECASE,
)
_BEFORE_A_NAME = {"mr", "mrs", "ms", "miss", "dr", "prof", "professor", "eng", "rev", "sir", "madam", "the", "student",
                  "trainee", "candidate", "graduate", "named", "above", "bearer", "m", "mme", "mlle"}
_AFTER_A_NAME = {"has", "have", "having", "who", "whose", "was", "is", "were", "of", "for", "from", "in", "on", "at", "by",
                 "with", "and", "born", "holder", "bearing", "successfully", "completed", "attended", "participated",
                 "student", "id", "registration", "reg", "no", "number", "this", "a", "an", "ne", "nee", "et", "pour",
                 "certificate", "degree", "diploma", "course", "national"}


def _name_after(text: str) -> str | None:
    """The two to six capitalised words that come first in ``text``, or nothing."""
    words: list[str] = []
    for line in text[:240].splitlines():
        for raw in line.split():
            word = raw.strip(" .,;:_…\"“”()*-")
            if not word:
                continue
            folded = fold_text(word)
            if not words and folded in _BEFORE_A_NAME:
                continue
            is_name = word[0].isupper() and all(ch.isalpha() or ch in "'’-." for ch in word)
            if not is_name or folded in _AFTER_A_NAME:
                return " ".join(words) if 2 <= len(words) <= 6 else None
            words.append(word)
            if raw.endswith((",", ";", ":")) and len(words) > 1:
                return " ".join(words) if len(words) <= 6 else None
        if len(words) > 1:
            break
    return " ".join(words) if 2 <= len(words) <= 6 else None


def with_holder_name(text: str) -> str:
    """The document's text, with a "Name:" line added when only the sentence says who it was given to."""
    text = _OTHER_NAME.sub(r"\1\2title", text or "")
    if _NAME_RE.search(text):
        return text
    found: dict[str, str] = {}
    for start in _GIVEN_TO.finditer(text):
        name = _name_after(text[start.end():])
        if name:
            found.setdefault(fold_text(name), name)
    return text + "".join(f"\nName: {name}\n" for name in found.values())


def recipient_views(people: list[RegisteredPerson]) -> list[RecipientView]:
    return [
        RecipientView(id=person.student_number, full_name=person.full_name, student_number=person.student_number)
        for person in people
    ]


def suggest_from_text(row: dict, text: str, prepared, by_number: dict[str, RegisteredPerson]) -> dict:
    """Somebody to confirm, for a document that names nobody clearly but does show a registered name."""
    if row["decision"] not in {"blank", "unmatched"} or row["extracted_student_number"] or _NAME_RE.search(text):
        return row
    found = match_certificate(text, "", prepared)
    people = [by_number[number] for number in found.candidate_ids if number in by_number][:3]
    if not people:
        return row
    exact = found.status == "auto_confirmed"
    confidence = 80 if exact else 60
    if len(people) == 1:
        reason = f"{people[0].full_name} {'is written' if exact else 'is close to a name written'} on this document. Please look at it and confirm the person."
    else:
        reason = "More than one registered person could be named on this document. Choose the person."
    return {
        **row,
        "decision": "review" if len(people) == 1 else "ambiguous",
        "confidence": confidence,
        "reason": reason,
        "alternatives": [_alternative(person, confidence, reason) for person in people],
    }
