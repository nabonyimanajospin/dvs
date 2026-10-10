#!/usr/bin/env python
"""Read-only: how public verification treats documents of archived institutions."""
from __future__ import annotations

import json
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text
from sqlalchemy.orm import joinedload

from app.core.database import SessionLocal
from app.models.document import Document
from app.models.enums import InstitutionStatus
from app.models.institution import Institution
from app.services.verification_service import verify_document_and_log

def main() -> None:
    db = SessionLocal()
    try:
        archived = db.query(Institution).filter(Institution.status == InstitutionStatus.archived).all()
        print("archived_institution_count:", len(archived))
        for inst in archived:
            docs = db.query(Document).filter(Document.institution_id == inst.id).count()
            print(f"  {inst.code} id={inst.id} docs={docs}")

        row = (
            db.query(Document)
            .options(joinedload(Document.institution))
            .join(Institution, Document.institution_id == Institution.id)
            .filter(Institution.status == InstitutionStatus.archived)
            .order_by(Document.id.asc())
            .first()
        )
        if not row:
            print("no_document_on_archived_institution: true")
            print("live_verify: skipped (no row to call verify_document_and_log)")
            return

        print("sample_public_id:", row.public_document_id)
        print("sample_doc_status:", row.status.value if row.status else None)
        print("sample_inst_status:", row.institution.status.value)
        result = verify_document_and_log(
            db,
            public_document_id=row.public_document_id,
            requester_ip="127.0.0.1",
            user_agent="archived-verify-report",
        )
        print("live_verify_document_and_log:")
        print(json.dumps(result, indent=2, default=str))
    finally:
        db.close()


if __name__ == "__main__":
    main()
