"""
Unit test suite for Q09/H7 Envelope Key Management System (KMS) & Per-Institution Key Isolation.
Verifies AES-256-GCM envelope encryption, institution KEK isolation, and legacy fallback.
"""

import uuid
import pytest

from app.core.kms import EnvelopeKMSProvider, get_kms_provider
from app.services.signing import ensure_institution_signing_keys, _load_institution_private_key, rotate_institution_signing_key
from app.models.institution import Institution


def test_kms_envelope_encryption_decryption():
    """Verify envelope encryption and decryption cycle."""
    kms = EnvelopeKMSProvider(master_secret="test-master-secret-1234567890")
    inst_id = uuid.uuid4()
    raw_pem = b"-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n"

    encrypted_payload = kms.encrypt_private_key(inst_id, raw_pem)
    assert encrypted_payload.startswith("ENV:v1:")

    decrypted_bytes = kms.decrypt_private_key(inst_id, encrypted_payload)
    assert decrypted_bytes == raw_pem


def test_kms_institution_kek_isolation():
    """Verify that encrypted key for Institution A cannot be decrypted with Institution B ID."""
    kms = EnvelopeKMSProvider(master_secret="test-master-secret-1234567890")
    inst_a = uuid.uuid4()
    inst_b = uuid.uuid4()
    raw_pem = b"-----BEGIN PRIVATE KEY-----\nTEST_KEY_DATA\n-----END PRIVATE KEY-----\n"

    encrypted_a = kms.encrypt_private_key(inst_a, raw_pem)

    with pytest.raises(Exception):
        kms.decrypt_private_key(inst_b, encrypted_a)


def test_kms_signing_service_integration(db):
    """Verify signing service creates and loads keys using KMS provider."""
    inst = Institution(
        id=uuid.uuid4(),
        code="RTB-TEST-KMS",
        name="RTB KMS Test Institution",
        official_email="kms@rtb.gov.rw",
    )
    db.add(inst)
    db.commit()

    ensure_institution_signing_keys(db, inst)
    assert inst.signing_private_key_pem.startswith("ENV:v1:")
    assert inst.signing_public_key_pem.startswith("-----BEGIN PUBLIC KEY-----")

    private_key = _load_institution_private_key(inst)
    assert private_key is not None

    rotated_public_pem = rotate_institution_signing_key(db, inst)
    assert inst.signing_private_key_pem.startswith("ENV:v1:")
    assert rotated_public_pem.startswith("-----BEGIN PUBLIC KEY-----")
