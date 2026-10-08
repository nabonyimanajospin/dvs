#!/usr/bin/env python
"""Verify audit chain integrity using the production HMAC verifier. Read-only."""
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.services.audit import verify_audit_chain


def main() -> None:
    db = SessionLocal()
    try:
        result = verify_audit_chain(db)
        print(result["message"])
        if not result.get("integrity_ok"):
            print(result)
        sys.exit(0 if result.get("integrity_ok") else 1)
    finally:
        db.close()


if __name__ == "__main__":
    main()
