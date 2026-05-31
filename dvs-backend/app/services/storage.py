from io import BytesIO
from pathlib import Path
from typing import Protocol

from app.core.config import settings


class StorageBackend(Protocol):
    def save(self, key: str, data: bytes) -> None:
        ...

    def read(self, key: str) -> bytes:
        ...

    def exists(self, key: str) -> bool:
        ...

    def delete(self, key: str) -> None:
        ...

    def public_url(self, key: str) -> str:
        ...


class LocalStorageBackend:
    def __init__(self) -> None:
        self._base_dir = Path(settings.UPLOAD_DIR)
        self._stamped_dir = Path(settings.STAMPED_DIR)
        self._base_dir.mkdir(parents=True, exist_ok=True)
        self._stamped_dir.mkdir(parents=True, exist_ok=True)

    def save(self, key: str, data: bytes) -> None:
        path = self._resolve(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def read(self, key: str) -> bytes:
        return self._resolve(key).read_bytes()

    def exists(self, key: str) -> bool:
        return self._resolve(key).exists()

    def delete(self, key: str) -> None:
        path = self._resolve(key)
        if path.exists():
            path.unlink()

    def public_url(self, key: str) -> str:
        if key.startswith("stamped/"):
            return f"/assets/stamped/{Path(key).name}"
        return key

    def _resolve(self, key: str) -> Path:
        safe_key = key.replace("\\", "/").lstrip("/")
        if safe_key.startswith("stamped/"):
            target = (self._stamped_dir / safe_key.removeprefix("stamped/")).resolve()
            root = self._stamped_dir.resolve()
        else:
            target = (self._base_dir / safe_key).resolve()
            root = self._base_dir.resolve()
        if root != target and root not in target.parents:
            raise ValueError("Storage key escapes configured storage directory")
        return target


class MinIOStorageBackend:
    def __init__(self) -> None:
        from minio import Minio

        self._bucket = settings.MINIO_BUCKET
        self._client = Minio(
            settings.MINIO_ENDPOINT,
            access_key=settings.MINIO_ACCESS_KEY,
            secret_key=settings.MINIO_SECRET_KEY,
            secure=settings.MINIO_SECURE,
        )
        if not self._client.bucket_exists(self._bucket):
            self._client.make_bucket(self._bucket)

    def save(self, key: str, data: bytes) -> None:
        self._client.put_object(
            self._bucket,
            key,
            BytesIO(data),
            length=len(data),
        )

    def read(self, key: str) -> bytes:
        response = self._client.get_object(self._bucket, key)
        try:
            return response.read()
        finally:
            response.close()
            response.release_conn()

    def exists(self, key: str) -> bool:
        try:
            self._client.stat_object(self._bucket, key)
            return True
        except Exception:
            return False

    def delete(self, key: str) -> None:
        self._client.remove_object(self._bucket, key)

    def public_url(self, key: str) -> str:
        return self._client.presigned_get_object(self._bucket, key)


def get_storage() -> StorageBackend:
    if settings.MINIO_ENDPOINT:
        try:
            return MinIOStorageBackend()
        except Exception:
            return LocalStorageBackend()
    return LocalStorageBackend()


_storage_instance: StorageBackend | None = None


def storage() -> StorageBackend:
    global _storage_instance
    if _storage_instance is None:
        _storage_instance = get_storage()
    return _storage_instance
