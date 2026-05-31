from app.services.document_id import generate_public_document_id


def test_public_document_id_is_not_sequential_and_contains_context():
    value = generate_public_document_id("AUCA", "DEG", 2026)
    assert value.startswith("AUCA-DEG-2026-")
    tail = value.split("-")[-1]
    assert len(tail) == 12


def test_public_document_id_is_unique():
    one = generate_public_document_id("AUCA", "DEG", 2026)
    two = generate_public_document_id("AUCA", "DEG", 2026)
    assert one != two
