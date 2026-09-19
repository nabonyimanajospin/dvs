"""
Unit tests for app/services/signing.py — Ed25519 digital signature service.

Covered scenarios:
  1. Per-institution key generation  — ensure_institution_signing_keys generates
     a fresh Ed25519 key pair and stores it on the institution object.
  2. Idempotency — calling ensure_institution_signing_keys again does NOT
     overwrite an existing key pair.
  3. Sign + verify (institution)     — sign_document_for_institution produces a
     signature that verify_signature_for_institution accepts.
  4. Tampered payload is rejected     — changing any field after signing causes
     verify_signature_for_institution to return False.
  5. Global key sign + verify        — sign_document / verify_signature pair
     using the global keys works end-to-end.
  6. Backward-compat fallback        — a signature created with fewer fields
     (no file_hash / meta_hash) is still accepted by the fallback logic in
     verify_signature_for_institution.

All tests are self-contained in memory — no filesystem, no DB queries.
"""
import base64
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

import pytest

pytest.importorskip("cryptography")

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import (
    BestAvailableEncryption,
    Encoding,
    PrivateFormat,
    PublicFormat,
)

from app.services.signing import (
    _canonical_document_payload,
    ensure_institution_signing_keys,
    sign_document_for_institution,
    verify_signature,
    verify_signature_for_institution,
)


# ─── Helpers ─────────────────────────────────────────────────────────────────

_TEST_PASSWORD = b"test-signing-key-password"


def _gen_pem_pair() -> tuple[str, str]:
    """Generate a fresh Ed25519 PEM key pair encrypted with the test password."""
    priv = Ed25519PrivateKey.generate()
    priv_pem = priv.private_bytes(
        Encoding.PEM,
        PrivateFormat.PKCS8,
        BestAvailableEncryption(_TEST_PASSWORD),
    ).decode()
    pub_pem = priv.public_key().public_bytes(
        Encoding.PEM, PublicFormat.SubjectPublicKeyInfo
    ).decode()
    return priv_pem, pub_pem


def _make_institution(has_keys: bool = False) -> SimpleNamespace:
    priv_pem, pub_pem = _gen_pem_pair() if has_keys else (None, None)
    return SimpleNamespace(
        id=uuid4(),
        code="AUCA",
        signing_private_key_pem=priv_pem,
        signing_public_key_pem=pub_pem,
        signing_key_created_at=None,
    )


def _fake_db() -> MagicMock:
    db = MagicMock()
    db.add = MagicMock()
    return db


# ─── Test: per-institution key generation ────────────────────────────────────

def test_ensure_institution_signing_keys_generates_key_pair():
    institution = _make_institution(has_keys=False)
    db = _fake_db()

    assert institution.signing_private_key_pem is None
    assert institution.signing_public_key_pem is None

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        ensure_institution_signing_keys(db, institution)

    assert institution.signing_private_key_pem is not None
    # Private key is encrypted via KMS envelope provider
    from app.core.kms import get_kms_provider
    kms = get_kms_provider()
    decrypted_bytes = kms.decrypt_private_key(institution.id, institution.signing_private_key_pem)
    assert b"PRIVATE KEY" in decrypted_bytes or "PRIVATE KEY" in decrypted_bytes.decode("utf-8")
    assert institution.signing_public_key_pem is not None
    assert "PUBLIC KEY" in institution.signing_public_key_pem
    # Timestamp should have been set
    assert institution.signing_key_created_at is not None
    db.add.assert_called_once_with(institution)


def test_ensure_institution_signing_keys_is_idempotent():
    """If keys already exist, calling again must not overwrite them."""
    institution = _make_institution(has_keys=True)
    original_priv = institution.signing_private_key_pem
    original_pub = institution.signing_public_key_pem
    db = _fake_db()

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        ensure_institution_signing_keys(db, institution)

    # Keys must be unchanged
    assert institution.signing_private_key_pem == original_priv
    assert institution.signing_public_key_pem == original_pub
    # db.add should NOT have been called (no mutation)
    db.add.assert_not_called()


# ─── Test: sign + verify (per-institution) ───────────────────────────────────

def test_sign_and_verify_for_institution_returns_true():
    institution = _make_institution(has_keys=True)
    db = _fake_db()
    doc_id = f"AUCA-DEG-2026-{uuid4().hex[:12].upper()}"

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        sig = sign_document_for_institution(
            db=db,
            institution=institution,
            public_document_id=doc_id,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2024,
            file_sha256="abc123hash",
            metadata_hash="def456hash",
        )
        valid = verify_signature_for_institution(
            institution=institution,
            public_document_id=doc_id,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2024,
            signature_b64=sig,
            file_sha256="abc123hash",
            metadata_hash="def456hash",
        )

    assert isinstance(sig, str)
    assert len(sig) > 0
    assert valid is True


# ─── Test: tampered payload is rejected ──────────────────────────────────────

def test_verify_institution_signature_fails_on_modified_holder():
    institution = _make_institution(has_keys=True)
    db = _fake_db()
    doc_id = f"AUCA-DEG-2026-{uuid4().hex[:12].upper()}"

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        sig = sign_document_for_institution(
            db=db,
            institution=institution,
            public_document_id=doc_id,
            holder_name="Jean Pierre",
            document_type="DEG",
            department="Computer Science",
            issue_year=2024,
        )
        # Verify with a different holder_name — must fail
        result = verify_signature_for_institution(
            institution=institution,
            public_document_id=doc_id,
            holder_name="Fake Person",          # tampered!
            document_type="DEG",
            department="Computer Science",
            issue_year=2024,
            signature_b64=sig,
        )

    assert result is False


def test_verify_institution_signature_fails_on_modified_year():
    institution = _make_institution(has_keys=True)
    db = _fake_db()
    doc_id = f"AUCA-DEG-2026-{uuid4().hex[:12].upper()}"

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        sig = sign_document_for_institution(
            db=db,
            institution=institution,
            public_document_id=doc_id,
            holder_name="Alice",
            document_type="DEG",
            department="Law",
            issue_year=2024,
        )
        result = verify_signature_for_institution(
            institution=institution,
            public_document_id=doc_id,
            holder_name="Alice",
            document_type="DEG",
            department="Law",
            issue_year=2099,                   # tampered year!
            signature_b64=sig,
        )

    assert result is False


def test_verify_institution_returns_false_if_no_public_key():
    institution = _make_institution(has_keys=False)
    result = verify_signature_for_institution(
        institution=institution,
        public_document_id="AUCA-DEG-2026-ABC",
        holder_name="Alice",
        document_type="DEG",
        department="Law",
        issue_year=2024,
        signature_b64=base64.b64encode(b"fakesig").decode(),
    )
    assert result is False


# ─── Test: global key sign + verify ──────────────────────────────────────────

def test_global_sign_and_verify_returns_true():
    """sign_document / verify_signature (legacy global key pair) round-trip."""
    doc_id = f"AUCA-TRN-2025-{uuid4().hex[:12].upper()}"

    with patch("app.services.signing._ensure_keys") as mock_keys:
        # Generate a real Ed25519 key pair for the test
        private_key = Ed25519PrivateKey.generate()
        public_key = private_key.public_key()
        mock_keys.return_value = (private_key, public_key)

        from app.services.signing import sign_document
        sig = sign_document(
            public_document_id=doc_id,
            holder_name="Bob Mugisha",
            document_type="TRN",
            department="Driving School",
            issue_year=2025,
            institution_code="AUCA",
        )
        valid = verify_signature(
            public_document_id=doc_id,
            holder_name="Bob Mugisha",
            document_type="TRN",
            department="Driving School",
            issue_year=2025,
            institution_code="AUCA",
            signature_b64=sig,
        )

    assert valid is True


# ─── Test: backward-compat fallback ──────────────────────────────────────────

def test_verify_institution_accepts_legacy_signature_without_hashes():
    """
    A signature created without file_sha256/metadata_hash (older format) should
    still be accepted by the backward-compatibility fallback in
    verify_signature_for_institution.
    """
    institution = _make_institution(has_keys=True)
    db = _fake_db()
    doc_id = f"AUCA-DEG-2025-{uuid4().hex[:12].upper()}"

    with patch("app.services.signing._get_key_password", return_value=_TEST_PASSWORD):
        from cryptography.hazmat.primitives.serialization import load_pem_private_key
        import json

        # Manually sign with the OLD payload format (no file_hash, no meta_hash)
        priv = load_pem_private_key(
            institution.signing_private_key_pem.encode(), password=_TEST_PASSWORD
        )
        old_payload = json.dumps(
            {
                "id": doc_id,
                "holder": "Alice B".strip().lower(),
                "type": "DEG",
                "dept": "law",
                "year": 2025,
                "inst": "AUCA",
                "file_hash": "",
                "meta_hash": "",
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
        legacy_sig = base64.b64encode(priv.sign(old_payload)).decode()

        # Verification should succeed through the fallback loop
        valid = verify_signature_for_institution(
            institution=institution,
            public_document_id=doc_id,
            holder_name="Alice B",
            document_type="DEG",
            department="Law",
            issue_year=2025,
            signature_b64=legacy_sig,
            file_sha256=None,
            metadata_hash=None,
        )

    assert valid is True
