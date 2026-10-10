"""Recipient conflicts are reported. No student row is created by this module."""

from app.services.batch_recipients import ExistingStudent, classify_recipients, parse_recipient_csv


def test_same_number_and_different_name_is_a_conflict_without_a_link():
    raw = (
        "full_name,student_number,email,department,grade_class,issue_year\n"
        "Aline Uwase,STU-0001,aline@example.test,ICT,Year 2,2026\n"
        "Wrong Person,STU-0002,wrong@example.test,ICT,,\n"
        ",STU-0003,missing@example.test,ICT,,\n"
    ).encode()
    drafts, problems, _notice = parse_recipient_csv(raw)
    extra = classify_recipients(
        drafts,
        [
            ExistingStudent("student-1", "STU-0001", "Aline Uwase", "aline@example.test", "ICT"),
            ExistingStudent("student-2", "STU-0002", "Real Person", "real@example.test", "ICT"),
        ],
    )
    problems.extend(extra)
    aline = next(row for row in drafts if row.student_number == "STU-0001")
    wrong = next(row for row in drafts if row.student_number == "STU-0002")
    assert aline.recognized_student_id == "student-1"
    assert aline.conflict_code is None
    assert wrong.recognized_student_id is None
    assert wrong.conflict_code == "same_number_different_name"
    assert "Real Person" in wrong.conflict_detail
    assert "Wrong Person" in wrong.conflict_detail
    assert any(problem.code == "empty_name" and problem.line == 4 for problem in problems)
    assert aline.department == "ICT"
    assert aline.issue_year == 2026
