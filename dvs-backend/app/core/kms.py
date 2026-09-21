"""
Q09 / H7 — Cryptographic Key Management System (KMS) & Envelope Encryption Module.
Provides modular, national-grade key management for institution RSA signing keys.
Implements per-institution Key Encryption Key (KEK) derivation and AES-256-GCM envelope encryption.
"""

import abc
import base64
import hashlib
import os
import uuid

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

from app.core.config import settings


class KMSProvider(abc.ABC):
    """Abstract Key Management System Provider Interface."""

    @abc.abstractmethod
    def encrypt_private_key(self, institution_id: str | uuid.UUID, pem_bytes: bytes) -> str:
        """Encrypt RSA private key PEM bytes for a specific institution."""
        pass

    @abc.abstractmethod
    def decrypt_private_key(self, institution_id: str | uuid.UUID, encrypted_payload: str) -> bytes:
        """Decrypt payload string into RSA private key PEM bytes."""
        pass


class EnvelopeKMSProvider(KMSProvider):
    """
    H7 — National-grade Envelope KMS Provider.
    Derives an isolated per-institution Key Encryption Key (KEK) using PBKDF2-HMAC-SHA256
    bound to institution_id, master_secret, and unique salt.
    Payload is encrypted with AES-256-GCM authenticated encryption.
    """

    def __init__(self, master_secret: str | None = None):
        secret = master_secret or settings.KMS_MASTER_KEY or settings.SIGNING_KEY_PASSWORD
        if not secret:
            raise ValueError(
                "KMS master key is not configured. "
                "Set KMS_MASTER_KEY or SIGNING_KEY_PASSWORD in your environment."
            )
        self._master_secret = secret.encode("utf-8")

    def _derive_kek(self, institution_id: str | uuid.UUID, salt: bytes) -> bytes:
        inst_str = str(institution_id).strip().lower()
        context_info = f"dvs:kek:{inst_str}".encode("utf-8")
        kdf = PBKDF2HMAC(
            algorithm=hashes.SHA256(),
            length=32,  # 256-bit key for AES-256-GCM
            salt=hashlib.sha256(context_info + salt).digest(),
            iterations=100_000,
        )
        return kdf.derive(self._master_secret)

    def encrypt_private_key(self, institution_id: str | uuid.UUID, pem_bytes: bytes) -> str:
        salt = os.urandom(16)
        nonce = os.urandom(12)  # 96-bit nonce for AES-GCM
        kek = self._derive_kek(institution_id, salt)

        aesgcm = AESGCM(kek)
        # Add institution_id as associated data (AAD) to prevent ciphertext swapping
        aad = str(institution_id).encode("utf-8")
        ciphertext = aesgcm.encrypt(nonce, pem_bytes, aad)

        salt_b64 = base64.b64encode(salt).decode("utf-8")
        nonce_b64 = base64.b64encode(nonce).decode("utf-8")
        ct_b64 = base64.b64encode(ciphertext).decode("utf-8")

        return f"ENV:v1:{salt_b64}:{nonce_b64}:{ct_b64}"

    def decrypt_private_key(self, institution_id: str | uuid.UUID, encrypted_payload: str) -> bytes:
        payload = encrypted_payload.strip()

        # Transparent legacy fallback for historical keys encrypted before envelope migration
        if not payload.startswith("ENV:v1:"):
            return self._legacy_decrypt(payload)

        parts = payload.split(":")
        if len(parts) != 5:
            raise ValueError("Invalid envelope payload structure")

        _, version, salt_b64, nonce_b64, ct_b64 = parts
        if version != "v1":
            raise ValueError(f"Unsupported envelope version '{version}'")

        salt = base64.b64decode(salt_b64)
        nonce = base64.b64decode(nonce_b64)
        ciphertext = base64.b64decode(ct_b64)

        kek = self._derive_kek(institution_id, salt)
        aesgcm = AESGCM(kek)
        aad = str(institution_id).encode("utf-8")

        return aesgcm.decrypt(nonce, ciphertext, aad)

    def _legacy_decrypt(self, payload: str) -> bytes:
        """Legacy AES/Fernet fallback for historical static-key encrypted payloads."""
        import base64
        from cryptography.fernet import Fernet

        legacy_secret = settings.SIGNING_KEY_PASSWORD.strip()
        key_bytes = hashlib.sha256(legacy_secret.encode("utf-8")).digest()
        fernet_key = base64.urlsafe_b64encode(key_bytes)
        fernet = Fernet(fernet_key)
        return fernet.decrypt(payload.encode("utf-8"))


_kms_instance: KMSProvider | None = None

# R17: Enumerated supported KMS provider names.  Adding a new provider requires
# both a concrete class implementing KMSProvider AND an entry in this set.
_SUPPORTED_KMS_PROVIDERS = {"envelope", "local", "vault", "aws"}


def get_kms_provider() -> KMSProvider:
    """Return configured KMSProvider instance (Singleton).

    R17: Validates the KMS_PROVIDER setting at first call. Raises ValueError for
    unsupported provider names so misconfigurations fail fast at startup rather
    than silently falling back to a different provider at runtime.
    """
    global _kms_instance
    if _kms_instance is None:
        provider_name = (settings.KMS_PROVIDER or "envelope").lower().strip()
        if provider_name not in _SUPPORTED_KMS_PROVIDERS:
            raise ValueError(
                f"Unsupported KMS_PROVIDER '{provider_name}'. "
                f"Supported values: {sorted(_SUPPORTED_KMS_PROVIDERS)}. "
                "Check your KMS_PROVIDER environment variable."
            )
        if provider_name == "aws":
            # AWS KMS provider requires boto3 and key ID configuration.
            if not settings.AWS_KMS_KEY_ID:
                raise ValueError(
                    "KMS_PROVIDER='aws' requires AWS_KMS_KEY_ID to be set. "
                    "Provide the full ARN or alias of your AWS KMS key."
                )
            # Import and instantiate the AWS KMS provider if available.
            try:
                from app.core.kms_aws import AwsKMSProvider  # type: ignore[import]
                _kms_instance = AwsKMSProvider()
            except ImportError:
                raise ValueError(
                    "KMS_PROVIDER='aws' requires the 'boto3' package. "
                    "Run: pip install boto3>=1.34.0"
                )
        else:
            # envelope, local, and vault all use the EnvelopeKMSProvider for now.
            # Vault and external HSM support can be wired here when needed.
            _kms_instance = EnvelopeKMSProvider()
    return _kms_instance
