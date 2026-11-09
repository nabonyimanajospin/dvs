"""A rejected form says, in plain words, what to fix, instead of "Validation failed", and never repeats what was typed."""
from app.core.exceptions import plain_validation_message


def test_a_missing_field_is_named_the_way_the_form_names_it():
    errors = [{"type": "missing", "loc": ("body", "level"), "msg": "Field required"}]
    assert plain_validation_message(errors) == "Please check the form: Level is required."


def test_several_problems_are_listed_once_each_and_at_most_three():
    errors = [
        {"type": "missing", "loc": ("body", "level"), "msg": "Field required"},
        {"type": "missing", "loc": ("body", "level"), "msg": "Field required"},
        {"type": "string_too_short", "loc": ("body", "program"), "msg": "too short", "ctx": {"min_length": 2}},
        {"type": "value_error", "loc": ("body", "email"), "msg": "value is not a valid email address"},
        {"type": "int_parsing", "loc": ("body", "enrollment_year"), "msg": "not an int"},
    ]
    message = plain_validation_message(errors)
    assert message == (
        "Please check the form: Level is required; Program or course must be at least 2 characters; "
        "Email: enter a valid email address."
    )


def test_our_own_validator_wording_is_kept_and_the_typed_value_is_never_echoed():
    errors = [{
        "type": "value_error", "loc": ("body", "date_of_birth"),
        "msg": "Value error, Date of birth cannot be in the future", "input": "2999-01-01",
    }, {
        "type": "string_too_long", "loc": ("body", "password"), "msg": "too long",
        "input": "hunter2-secret", "ctx": {"max_length": 128},
    }]
    message = plain_validation_message(errors)
    assert "Date of birth cannot be in the future" in message
    assert "Password is too long (at most 128 characters)" in message
    assert "2999" not in message and "hunter2" not in message


def test_nothing_usable_still_gives_a_sentence():
    assert plain_validation_message([]) == "Please check the form and try again."
