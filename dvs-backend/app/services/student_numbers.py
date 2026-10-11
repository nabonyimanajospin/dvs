"""Student numbers handed out automatically when an institution does not supply its own."""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.institution import Institution
from app.models.student import Student

NUMBER_WIDTH = 5


def next_student_number(db: Session, institution_id) -> str:
    """The next free number for this institution, e.g. KLI-00001, KLI-00002.

    It continues after the highest automatic number already used, so a deleted or edited
    student never makes a number repeat. Numbers the institution typed itself are ignored.
    """
    code = db.execute(select(Institution.code).where(Institution.id == institution_id)).scalar_one()
    prefix = f"{code}-"
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    existing = db.execute(
        select(Student.student_number).where(
            Student.institution_id == institution_id,
            Student.student_number.startswith(prefix, autoescape=True),
        )
    ).scalars()
    highest = 0
    for number in existing:
        match = pattern.match(number or "")
        if match:
            highest = max(highest, int(match.group(1)))
    return f"{prefix}{highest + 1:0{NUMBER_WIDTH}d}"
