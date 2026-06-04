import io
import re
from pathlib import Path

import qrcode


def _safe_filename(document_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9\-_]", "", document_id)


def generate_qr_bytes(verify_url: str) -> bytes:
    """Generate QR code PNG bytes in memory."""
    img = qrcode.make(verify_url)
    with io.BytesIO() as buf:
        img.save(buf, format="PNG")
        return buf.getvalue()


def generate_qr_image(document_id: str, verify_url: str, qr_dir: str) -> str:
    out_dir = Path(qr_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    file_name = f"{_safe_filename(document_id)}.png"
    output_path = out_dir / file_name
    if not str(output_path).startswith(str(out_dir)):
        raise ValueError("Invalid document ID")
    img = qrcode.make(verify_url)
    img.save(output_path)
    return file_name

