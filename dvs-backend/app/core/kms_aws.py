"""
AWS KMS Provider for DVS envelope encryption.

Uses AWS KMS GenerateDataKey to create a per-encryption 256-bit data key (DEK),
encrypts the RSA private key PEM with AES-256-GCM locally, then stores only the
encrypted DEK (never the plaintext DEK).  On decryption, calls KMS Decrypt to
recover the plaintext DEK, then decrypts the payload locally.

Payload format:  AWS:v1:{key_id_b64}:{enc_dek_b64}:{nonce_b64}:{ciphertext_b64}

  key_id_b64    — base64 of the KMS key ID used (for audit / key rotation)
  enc_dek_b64   — KMS-encrypted (ciphertext) data key blob
  nonce_b64     — 96-bit AES-GCM nonce
  ciphertext_b64 — AES-256-GCM ciphertext (includes 128-bit auth tag)

Security properties
-------------------
- Plaintext DEK is never stored — it lives in memory only for the duration of
  the encrypt/decrypt operation.
- AES-GCM provides authenticated encryption; the institution_id is bound as
  Associated Data (AAD) so a ciphertext cannot be moved to another institution.
- All AWS API errors are re-raised so the caller (KMS factory) can fail fast.

Requirements
------------
  pip install boto3>=1.34.0

Configuration
-------------
  KMS_PROVIDER=aws
  AWS_KMS_KEY_ID=<full ARN or alias/dvs-signing-key>
  AWS_REGION=<your-region>
  AWS_ACCESS_KEY_ID=<key>          # or use IAM role / instance profile
  AWS_SECRET_ACCESS_KEY=<secret>
"""

from __future__ import annotations

import base64
import os
import uuid

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings
from app.core.kms import KMSProvider

_PAYLOAD_PREFIX = "AWS:v1"


class AwsKMSProvider(KMSProvider):
    """AWS KMS envelope encryption provider.

    Conforms to the ``KMSProvider`` interface defined in ``app.core.kms``.
    """

    def __init__(self) -> None:
        if not settings.AWS_KMS_KEY_ID:
            raise ValueError(
                "AwsKMSProvider requires AWS_KMS_KEY_ID to be set. "
                "Provide the full ARN or alias of your AWS KMS key."
            )
        self._key_id = settings.AWS_KMS_KEY_ID

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _boto_client(self):
        """Return a configured boto3 KMS client."""
        try:
            import boto3
        except ImportError as exc:
            raise ImportError(
                "boto3 is required for AwsKMSProvider. Run: pip install boto3>=1.34.0"
            ) from exc

        kwargs: dict = {"region_name": settings.AWS_REGION or "us-east-1"}
        if settings.AWS_ACCESS_KEY_ID and settings.AWS_SECRET_ACCESS_KEY:
            kwargs["aws_access_key_id"] = settings.AWS_ACCESS_KEY_ID
            kwargs["aws_secret_access_key"] = settings.AWS_SECRET_ACCESS_KEY

        return boto3.client("kms", **kwargs)

    # ------------------------------------------------------------------
    # KMSProvider interface
    # ------------------------------------------------------------------

    def encrypt_private_key(
        self, institution_id: str | uuid.UUID, pem_bytes: bytes
    ) -> str:
        """Encrypt RSA private key PEM using AWS KMS data key envelope encryption."""
        client = self._boto_client()

        # Ask KMS to generate a 256-bit data key.
        # We receive both the plaintext DEK (for local use) and its encrypted form.
        response = client.generate_data_key(
            KeyId=self._key_id,
            KeySpec="AES_256",
        )
        plaintext_dek: bytes = response["Plaintext"]        # 32 bytes
        encrypted_dek: bytes = response["CiphertextBlob"]  # opaque KMS blob

        # Encrypt the PEM locally with the plaintext DEK using AES-256-GCM.
        nonce = os.urandom(12)  # 96-bit nonce (NIST recommended for GCM)
        aad = str(institution_id).encode("utf-8")  # binds ciphertext to institution

        aesgcm = AESGCM(plaintext_dek)
        ciphertext = aesgcm.encrypt(nonce, pem_bytes, aad)

        # Zero the plaintext DEK from memory as soon as possible.
        # Python's GC doesn't guarantee immediate zeroing, but this is best-effort.
        del plaintext_dek

        # Encode all opaque blobs as base64 for safe storage in a TEXT column.
        key_id_b64 = base64.b64encode(self._key_id.encode("utf-8")).decode("utf-8")
        enc_dek_b64 = base64.b64encode(encrypted_dek).decode("utf-8")
        nonce_b64 = base64.b64encode(nonce).decode("utf-8")
        ct_b64 = base64.b64encode(ciphertext).decode("utf-8")

        return f"{_PAYLOAD_PREFIX}:{key_id_b64}:{enc_dek_b64}:{nonce_b64}:{ct_b64}"

    def decrypt_private_key(
        self, institution_id: str | uuid.UUID, encrypted_payload: str
    ) -> bytes:
        """Decrypt an AWS envelope payload back to raw PEM bytes."""
        payload = encrypted_payload.strip()

        if not payload.startswith(_PAYLOAD_PREFIX + ":"):
            raise ValueError(
                f"Payload does not start with '{_PAYLOAD_PREFIX}:'. "
                "This payload was not created by AwsKMSProvider."
            )

        parts = payload.split(":")
        if len(parts) != 6:
            raise ValueError(
                f"Invalid AWS KMS payload structure: expected 6 colon-separated parts, "
                f"got {len(parts)}."
            )

        _, version, key_id_b64, enc_dek_b64, nonce_b64, ct_b64 = parts
        if version != "v1":
            raise ValueError(f"Unsupported AWS KMS payload version '{version}'.")

        encrypted_dek = base64.b64decode(enc_dek_b64)
        nonce = base64.b64decode(nonce_b64)
        ciphertext = base64.b64decode(ct_b64)

        # Ask AWS KMS to decrypt the encrypted DEK.
        client = self._boto_client()
        response = client.decrypt(
            CiphertextBlob=encrypted_dek,
            KeyId=self._key_id,
        )
        plaintext_dek: bytes = response["Plaintext"]

        # Decrypt the PEM bytes locally.
        aad = str(institution_id).encode("utf-8")
        aesgcm = AESGCM(plaintext_dek)
        try:
            pem_bytes = aesgcm.decrypt(nonce, ciphertext, aad)
        except Exception as exc:
            raise ValueError(
                "AES-GCM decryption failed — the payload may be corrupt or the "
                "institution_id does not match the one used during encryption."
            ) from exc
        finally:
            del plaintext_dek  # best-effort memory cleanup

        return pem_bytes
