"""Read uploaded certificates and pair them with registered students.

This path never creates a student. The existing CSV import is unchanged.
"""

from __future__ import annotations

from datetime import date
from pathlib import Path
from uuid import UUID

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.models.student import Student
from app.services.bulk_document_service import (
    ALLOWED_DOCUMENT_TYPES,
    MAX_BULK_ROWS,
    MAX_ZIP_BYTES,
    load_pdfs_from_zip,
)
from app.services.certificate_match import (
    CertificateFile,
    RegisteredPerson,
    analyse_certificates,
    extract_pdf_texts,
    sha256_hex,
)
from app.services import upload_validation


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
        )
        for row in rows
    ]


def collect_certificate_pdfs(
    pdf_zip: UploadFile | None,
    pdf_files: list[UploadFile] | None,
) -> dict[str, bytes]:
    """Map a lowercase filename to PDF bytes. A ZIP and loose PDFs can be combined."""
    pdfs: dict[str, bytes] = {}
    total = 0

    if pdf_zip is not None and getattr(pdf_zip, "filename", None):
        zip_bytes = pdf_zip.file.read(MAX_ZIP_BYTES + 1)
        if len(zip_bytes) > MAX_ZIP_BYTES:
            raise HTTPException(status_code=413, detail="ZIP file exceeds the maximum size of 100 MB.")
        if zip_bytes:
            pdfs.update(load_pdfs_from_zip(zip_bytes))
            total += sum(len(item) for item in pdfs.values())

    for upload in pdf_files or []:
        filename = getattr(upload, "filename", None) or ""
        basename = Path(filename.replace("\\", "/")).name
        if not basename or basename.startswith("."):
            continue
        if not basename.lower().endswith(".pdf"):
            raise HTTPException(status_code=400, detail=f"{basename} is not a PDF.")
        content = upload.file.read(upload_validation.MAX_PDF_BYTES + 1)
        if len(content) > upload_validation.MAX_PDF_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"PDF '{basename}' exceeds the maximum size of {upload_validation.MAX_PDF_BYTES // (1024 * 1024)} MB.",
            )
        upload_validation.validate_pdf_content(content)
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


def propose_matches(pdfs: dict[str, bytes], people: list[RegisteredPerson]) -> list[dict]:
    names = list(pdfs)
    try:
        texts = extract_pdf_texts([pdfs[name] for name in names])
    except TimeoutError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if len(texts) != len(names):
        texts = [""] * len(names)
    files = [
        CertificateFile(filename=name, content=pdfs[name], text=text)
        for name, text in zip(names, texts)
    ]
    return analyse_certificates(files, people)


def rows_from_assignments(
    assignments: list[dict],
    pdfs: dict[str, bytes],
    people: list[RegisteredPerson],
    *,
    issue_year: int | None = None,
) -> tuple[list[dict], list[dict]]:
    """Turn confirmed choices into the rows the existing registrar already understands."""
    year = issue_year or date.today().year
    by_number = {person.student_number.casefold(): person for person in people}
    parsed: list[dict] = []
    failed: list[dict] = []
    seen_files: set[str] = set()
    seen_hash: dict[str, str] = {}
    seen_type: set[tuple[str, str]] = set()

    for index, item in enumerate(assignments, start=1):
        filename = Path(str(item.get("filename") or "").replace("\\", "/")).name
        student_number = str(item.get("student_number") or "").strip()
        document_type = str(item.get("document_type") or "").strip().upper()
        key = filename.casefold()
        if not filename or key not in pdfs:
            failed.append({"row": index, "error": f"PDF '{filename or 'unknown'}' was not in this upload."})
            continue
        if key in seen_files:
            failed.append({"row": index, "error": f"Duplicate pdf_filename in this batch: {filename}"})
            continue
        if document_type not in ALLOWED_DOCUMENT_TYPES:
            failed.append({"row": index, "error": f"document_type must be one of {', '.join(sorted(ALLOWED_DOCUMENT_TYPES))}."})
            continue
        person = by_number.get(student_number.casefold())
        if person is None:
            failed.append({
                "row": index,
                "error": f"Student {student_number} is not on the register. A certificate cannot create a person.",
            })
            continue
        digest = sha256_hex(pdfs[key])
        if digest in seen_hash:
            failed.append({"row": index, "error": f"This file is identical to {seen_hash[digest]}."})
            continue
        type_key = (person.student_number.casefold(), document_type)
        if type_key in seen_type:
            failed.append({
                "row": index,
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
                "qr_position": item.get("qr_position") or "bottom_right",
                "pdf_filename": filename,
                "pdf_key": key,
            }
        )

    return parsed, failed
