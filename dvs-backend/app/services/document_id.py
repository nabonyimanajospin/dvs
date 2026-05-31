import uuid


def generate_public_document_id(institution_code: str, document_type: str, year: int) -> str:
    random_tail = uuid.uuid4().hex[:12].upper()
    inst = institution_code.strip().upper()
    dtype = document_type.strip().upper()[:4]
    return f"{inst}-{dtype}-{year}-{random_tail}"
