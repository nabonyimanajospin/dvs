#!/usr/bin/env python
"""List issued documents whose original PDF has no visible content (read-only).

Before blank PDFs were refused at registration, an empty sheet could be stamped and then verify as
authentic. This finds any such documents so an administrator can revoke them. It changes nothing.

    python scripts/report_blank_documents.py
"""
from __future__ import annotations

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models.document import Document
from app.services.storage import storage
from app.services.upload_validation import pdf_is_blank


def main() -> int:
    blank: list[Document] = []
    unreadable = 0
    checked = 0
    with SessionLocal() as db:
        rows = (
            db.query(Document)
            .filter(Document.deleted_at.is_(None), Document.file_object_key.isnot(None))
            .order_by(Document.created_at.asc())
            .all()
        )
        for row in rows:
            try:
                content = storage().read(row.file_object_key)
            except Exception:
                unreadable += 1
                continue
            checked += 1
            if pdf_is_blank(content):
                blank.append(row)

    print(f"Checked {checked} documents ({unreadable} stored files could not be read).")
    if not blank:
        print("No blank documents found.")
        return 0
    print(f"{len(blank)} document(s) have a blank original PDF. Review each and revoke it if it is not genuine:\n")
    for row in blank:
        print(f"  {row.public_document_id}  status={row.status.value}  holder={row.holder_name}  created={row.created_at}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
