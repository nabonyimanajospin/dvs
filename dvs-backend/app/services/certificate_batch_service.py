"""Read uploaded certificates and pair them with registered students.

This path never creates a student. The existing CSV import is unchanged.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.clock import local_today
from app.models.student import Student
from app.services import upload_validation
from app.services.image_pdf import IMAGE_SUFFIXES, ensure_pdf_bytes
from app.services.pdf_embed import normalize_position
from app.services.bulk_document_service import (
    ALLOWED_DOCUMENT_TYPES,
    MAX_BULK_ROWS,
    MAX_ZIP_BYTES,
    load_pdfs_from_zip,
)
from app.services.batch_matching import prepare_recipients
from app.services.certificate_names import recipient_views, suggest_from_text, with_holder_name
from app.services.certificate_match import (
    CertificateFile,
    RegisteredPerson,
    analyse_certificates,
    extract_pdf_texts,
    sha256_hex,
    unreadable_row,
)


def load_people(
    db: Session, institution_id, student_ids: list[UUID] | None = None
) -> list[RegisteredPerson]:
    query = db.query(Student).filter(Student.institution_id == institution_id)
    if student_ids:
        query = query.filter(Student.id.in_(student_ids))
    rows = query.order_by(Student.full_name.asc()).all()
    return [
        RegisteredPerson(
            student_number=row.student_number,
            full_name=row.full_name,
            email=row.email,
            department=row.department or row.program,
            id=str(row.id),
        )
        for row in rows
    ]


def collect_certificate_pdfs(
    pdf_zip: UploadFile | None,
    pdf_files: list[UploadFile] | None,
) -> dict[str, bytes]:
    """Map a lowercase filename to PDF bytes. A ZIP and loose files can be combined, and a photo
    (JPG or PNG) becomes a one-page PDF under its own name.

    A damaged or password-protected file stays in the result instead of failing the whole upload:
    ``propose_matches`` reports it as unreadable, and registering it is refused for that one file.
    """
    pdfs: dict[str, bytes] = {}
    total = 0

    if pdf_zip is not None and getattr(pdf_zip, "filename", None):
        zip_bytes = pdf_zip.file.read(MAX_ZIP_BYTES + 1)
        if len(zip_bytes) > MAX_ZIP_BYTES:
            raise HTTPException(status_code=413, detail="ZIP file exceeds the maximum size of 100 MB.")
        if zip_bytes:
            pdfs.update(load_pdfs_from_zip(zip_bytes, lenient=True))
            total += sum(len(item) for item in pdfs.values())

    for upload in pdf_files or []:
        filename = getattr(upload, "filename", None) or ""
        basename = Path(filename.replace("\\", "/")).name
        if not basename or basename.startswith("."):
            continue
        if not basename.lower().endswith((".pdf", *IMAGE_SUFFIXES)):
            raise HTTPException(status_code=400, detail=f"{basename} is not a PDF, JPG or PNG.")
        content = upload.file.read(upload_validation.MAX_PDF_BYTES + 1)
        if len(content) > upload_validation.MAX_PDF_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"PDF '{basename}' exceeds the maximum size of {upload_validation.MAX_PDF_BYTES // (1024 * 1024)} MB.",
            )
        try:
            content = ensure_pdf_bytes(content)
        except HTTPException:
            pass  # a damaged photo: left as it is, so it is reported by name
        key = basename.casefold()
        if key in pdfs:
            raise HTTPException(status_code=400, detail=f"Duplicate PDF filename: {basename}")
        total += len(content)
        if total > MAX_ZIP_BYTES or len(pdfs) >= MAX_BULK_ROWS:
            raise HTTPException(status_code=413, detail="The upload exceeds the bulk limit of 200 PDFs or 100 MB.")
        pdfs[key] = content

    if not pdfs:
        raise HTTPException(status_code=400, detail="Add at least one PDF, or a ZIP of PDFs.")
    if len(pdfs) > MAX_BULK_ROWS:
        raise HTTPException(status_code=413, detail="Bulk import exceeds the maximum of 200 PDFs.")
    return pdfs


def propose_matches(
    pdfs: dict[str, bytes],
    people: list[RegisteredPerson],
    registered: dict[str, str] | None = None,
) -> list[dict]:
    names = list(pdfs)
    # One damaged or password-protected file must not stop the other 199: it is set aside and named.
    unreadable: dict[str, str] = {}
    readable: list[str] = []
    for name in names:
        try:
            upload_validation.validate_pdf_content(pdfs[name])
            readable.append(name)
        except HTTPException as exc:
            unreadable[name] = str(exc.detail)
    try:
        texts = extract_pdf_texts([pdfs[name] for name in readable])
    except TimeoutError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(texts) != len(readable):
        texts = [""] * len(readable)
    texts = [with_holder_name(text) for text in texts]
    files = [
        CertificateFile(filename=name, content=pdfs[name], text=text, empty=upload_validation.pdf_is_blank(pdfs[name]))
        for name, text in zip(readable, texts)
    ]
    rows = {row["filename"]: row for row in analyse_certificates(files, people)}
    prepared = prepare_recipients(recipient_views(people))
    by_number = {person.student_number: person for person in people}
    for name, text in zip(readable, texts):
        rows[name] = suggest_from_text(rows[name], text, prepared, by_number)
    for name, reason in unreadable.items():
        rows[name] = unreadable_row(name, pdfs[name], reason, people)
    # An exact copy of a file this institution has already registered can never be registered again.
    for name, row in list(rows.items()):
        existing = (registered or {}).get(row["sha256"])
        if existing and row["decision"] not in {"empty-file", "unreadable"}:
            rows[name] = {
                **row,
                "decision": "already-registered",
                "student_number": None,
                "student_name": None,
                "student_email": None,
                "confidence": 0,
                "alternatives": [],
                "existing_document_id": existing,
                "reason": f"This exact file is already registered as {existing}. It cannot be registered twice.",
            }
    return [rows[name] for name in names]


def parse_validity(value) -> tuple[datetime | None, bool]:
    """Read a validity end date sent by the screen. Returns (end, ok); no value means it never expires.

    The end must be in the future and no more than 50 years away, so a typo cannot create a document that is
    already expired or that outlives everyone.
    """
    text = str(value or "").strip()
    if not text:
        return None, True
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None, False
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if parsed <= now or parsed > now + timedelta(days=366 * 50):
        return None, False
    return parsed, True


def rows_from_assignments(
    assignments: list[dict],
    pdfs: dict[str, bytes],
    people: list[RegisteredPerson],
    *,
    issue_year: int | None = None,
) -> tuple[list[dict], list[dict]]:
    """Turn confirmed choices into the rows the existing registrar already understands."""
    year = issue_year or local_today().year
    by_number = {person.student_number.casefold(): person for person in people}
    parsed: list[dict] = []
    failed: list[dict] = []
    seen_files: set[str] = set()
    seen_hash: dict[str, str] = {}
    seen_type: set[tuple[str, str]] = set()
    # A file is "shared" only when the person asked for it AND it really goes to 2+ people here.
    wanted = Counter(
        Path(str(item.get("filename") or "").replace("\\", "/")).name.casefold()
        for item in assignments
        if item.get("shared")
    )

    for index, item in enumerate(assignments, start=1):
        filename = Path(str(item.get("filename") or "").replace("\\", "/")).name
        student_number = str(item.get("student_number") or "").strip()
        document_type = str(item.get("document_type") or "").strip().upper()
        key = filename.casefold()
        if not filename or key not in pdfs:
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": f"PDF '{filename or 'unknown'}' was not in this upload."})
            continue
        shared = bool(item.get("shared")) and wanted[key] > 1
        if key in seen_files and not shared:
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": f"Duplicate pdf_filename in this batch: {filename}"})
            continue
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": f"document_type must be one of {', '.join(sorted(ALLOWED_DOCUMENT_TYPES))}."})
            continue
        qr_position = normalize_position(str(item.get("qr_position") or "bottom_right"))
        if qr_position is None:
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": "The QR code position is not valid."})
            continue
        expires_at, validity_ok = parse_validity(item.get("expires_at"))
        if not validity_ok:
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": "The validity end date is not valid. It must be in the future."})
            continue
        person = by_number.get(student_number.casefold())
        if person is None:
            failed.append({
                "row": index, "filename": filename, "student_number": student_number,
                "error": f"Student {student_number} is not on the register. A certificate cannot create a person.",
            })
            continue
        digest = sha256_hex(pdfs[key])
        if digest in seen_hash and not (shared and seen_hash[digest].casefold() == key):
            failed.append({"row": index, "filename": filename, "student_number": student_number, "error": f"This file is identical to {seen_hash[digest]}."})
            continue
        type_key = (person.student_number.casefold(), document_type)
        if type_key in seen_type:
            failed.append({
                "row": index, "filename": filename, "student_number": student_number,
                "error": f"{person.full_name} already has this type of certificate in this batch.",
            })
            continue

        department = (person.department or "General").strip() or "General"
        seen_files.add(key)
        seen_hash[digest] = filename
        seen_type.add(type_key)
        parsed.append(
            {
                "row": index,
                "holder_name": person.full_name,
                "document_type": document_type,
                "department": department[:120],
                "issue_year": year,
                "grade_class": None,
                "custom_document_id": None,
                "evidence_type": None,
                "holder_email": person.email,
                "student_number": person.student_number,
                "qr_position": qr_position,
                "expires_at": expires_at,
                "pdf_filename": filename,
                "pdf_key": key,
                "shared_source": shared,
                "create_pin": bool(item.get("create_pin")),
            }
        )

    return parsed, failed
