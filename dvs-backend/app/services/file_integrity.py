"""
Cryptographic File Integrity Service for DDVS.

Provides deterministic SHA-256 computation, streaming digest generation for
large PDF uploads/stamps, and constant-time verification against timing attacks.
"""

from __future__ import annotations

import hashlib
import hmac
import os
from pathlib import Path
from typing import BinaryIO, Union

_DEFAULT_CHUNK_SIZE = 64 * 1024  # 64 KB chunks for streaming I/O


def sha256_bytes(content: bytes) -> str:
    """Compute hex-encoded SHA-256 digest of in-memory byte content."""
    if not isinstance(content, (bytes, bytearray)):
        raise TypeError(f"Expected bytes or bytearray, got {type(content).__name__}")
    return hashlib.sha256(content).hexdigest().lower()


def sha256_file(filepath: Union[str, Path], chunk_size: int = _DEFAULT_CHUNK_SIZE) -> str:
    """Compute hex-encoded SHA-256 digest of a file using buffered streaming.

    Prevents memory exhaustion on large documents and stamped PDFs.
    """
    path = Path(filepath)
    if not path.is_file():
        raise FileNotFoundError(f"File not found for integrity hashing: {path}")

    hasher = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(chunk_size):
            hasher.update(chunk)
    return hasher.hexdigest().lower()


def sha256_stream(stream: BinaryIO, chunk_size: int = _DEFAULT_CHUNK_SIZE) -> str:
    """Compute hex-encoded SHA-256 digest from a readable binary stream.

    Leaves the stream at its current position after reading. Callers should
    seek(0) before or after if needed.
    """
    hasher = hashlib.sha256()
    while chunk := stream.read(chunk_size):
        hasher.update(chunk)
    return hasher.hexdigest().lower()


def verify_file_hash(
    target: Union[bytes, str, Path],
    expected_hash: str,
    chunk_size: int = _DEFAULT_CHUNK_SIZE,
) -> bool:
    """Verify file or byte content matches expected SHA-256 digest.

    Uses ``hmac.compare_digest`` to prevent timing side-channel attacks.
    """
    if not expected_hash:
        return False

    expected_clean = expected_hash.strip().lower()

    if isinstance(target, (bytes, bytearray)):
        actual_hash = sha256_bytes(target)
    elif isinstance(target, (str, Path)):
        if not os.path.exists(target):
            return False
        actual_hash = sha256_file(target, chunk_size=chunk_size)
    else:
        raise TypeError(f"Unsupported target type for hash verification: {type(target).__name__}")

    return hmac.compare_digest(actual_hash, expected_clean)


def compute_file_digest_and_size(
    target: Union[bytes, str, Path],
) -> tuple[str, int]:
    """Compute both SHA-256 digest and total byte size for audit snapshotting."""
    if isinstance(target, (bytes, bytearray)):
        return sha256_bytes(target), len(target)
    elif isinstance(target, (str, Path)):
        path = Path(target)
        size = path.stat().st_size
        return sha256_file(path), size
    else:
        raise TypeError(f"Unsupported target type: {type(target).__name__}")
