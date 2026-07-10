from app.services.otp_service import (
    generate_otp_code,
    get_otp_code,
    validate_otp_code,
    store_otp_code,
    issue_proof_access_token,
    validate_proof_access_token,
)


def test_generate_otp_code_returns_6_digits():
    code = generate_otp_code()
    assert len(code) == 6
    assert code.isdigit()


def test_store_and_get_otp_code():
    public_document_id = "TEST-OTP-123"
    code = "123456"
    store_otp_code(public_document_id, code)
    assert get_otp_code(public_document_id) == code


def test_validate_otp_code_consumes_code():
    public_document_id = "TEST-OTP-456"
    code = "654321"
    store_otp_code(public_document_id, code)
    assert validate_otp_code(public_document_id, code) is True
    assert get_otp_code(public_document_id) is None


def test_validate_otp_code_rejects_wrong_code():
    public_document_id = "TEST-OTP-789"
    code = "111222"
    store_otp_code(public_document_id, code)
    assert validate_otp_code(public_document_id, "000000") is False
    assert get_otp_code(public_document_id) == code


# ── proof access token ────────────────────────────────────────────────────────

def test_issue_proof_access_token_returns_string():
    token = issue_proof_access_token("DOC-001")
    assert isinstance(token, str)
    assert len(token) > 10


def test_validate_proof_access_token_accepts_valid_token():
    doc_id = "DOC-PROOF-001"
    token = issue_proof_access_token(doc_id)
    assert validate_proof_access_token(doc_id, token) is True


def test_validate_proof_access_token_rejects_wrong_token():
    doc_id = "DOC-PROOF-002"
    issue_proof_access_token(doc_id)
    assert validate_proof_access_token(doc_id, "wrong-token") is False


def test_validate_proof_access_token_rejects_none():
    assert validate_proof_access_token("DOC-PROOF-003", None) is False


def test_validate_proof_access_token_rejects_empty_string():
    assert validate_proof_access_token("DOC-PROOF-004", "") is False


def test_concurrent_proof_tokens_do_not_collide():
    """Two simultaneous verifiers of the same document must each get a valid token."""
    doc_id = "DOC-CONCURRENT-001"
    token1 = issue_proof_access_token(doc_id)
    token2 = issue_proof_access_token(doc_id)
    # Both tokens must be independently valid
    assert validate_proof_access_token(doc_id, token1) is True
    assert validate_proof_access_token(doc_id, token2) is True
    # The two tokens must be different
    assert token1 != token2
