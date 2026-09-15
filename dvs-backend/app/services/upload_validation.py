from fastapi import HTTPException, UploadFile

MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_LOGO_BYTES = 2 * 1024 * 1024


def read_upload_bytes(source_file: UploadFile, *, max_bytes: int = MAX_PDF_BYTES) -> bytes:
    """Read an upload with a hard byte cap (UploadFile.size may be None)."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = source_file.file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail="PDF file is too large. Maximum allowed size is 20 MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def validate_pdf_content(content: bytes) -> None:
    if not content.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Uploaded file must be a valid PDF document.")
        
    # V04 — PDF parsing sandboxing / memory limits
    # Prevent zip-bombs or highly malicious PDFs from crashing the worker
    try:
        import pypdf
        import io
        # Parse strict to reject malformed/suspiciously nested structures
        reader = pypdf.PdfReader(io.BytesIO(content), strict=True)
        if len(reader.pages) > 500:
            raise HTTPException(status_code=413, detail="PDF exceeds maximum allowed pages (500).")
            
        # Optional: check if the first page is readable without crashing
        _ = reader.pages[0]
    except HTTPException:
        raise
    except Exception:
        # Catch any parsing errors, including decompression bombs caught by pypdf
        raise HTTPException(status_code=400, detail="Failed to safely parse PDF file. It may be corrupt or encrypted.")


def validate_logo_content(content: bytes) -> str:
    """Return file extension for a supported logo image (PNG, JPEG, WebP)."""
    if len(content) < 12:
        raise HTTPException(status_code=400, detail="Logo file is too small or invalid.")
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    raise HTTPException(
        status_code=400,
        detail="Logo must be PNG, JPEG, or WebP (max 2 MB).",
    )
