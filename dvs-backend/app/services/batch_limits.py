"""Caps and the single switch for saved certificate batches.

Plan cards may mention bulk registration on Growth and Institutional.
Those sentences are advertising. This constant is the only gate.
"""

# The only plan check for saved batches. Every current plan is included.
BATCH_ENTITLED_PLAN_SLUGS = frozenset({"free", "starter", "growth", "institutional"})

BATCH_RECIPIENT_UPLOADS_PER_HOUR = 30
BATCH_FILE_UPLOADS_PER_HOUR = 10


def plan_allows_batches(slug: str | None) -> bool:
    if not slug:
        return True
    return slug in BATCH_ENTITLED_PLAN_SLUGS


def assert_batch_allowed(db, institution_id) -> None:
    from fastapi import HTTPException
    from sqlalchemy.orm import joinedload

    from app.models.billing import InstitutionSubscription

    sub = (
        db.query(InstitutionSubscription)
        .options(joinedload(InstitutionSubscription.plan))
        .filter(InstitutionSubscription.institution_id == institution_id)
        .first()
    )
    slug = sub.plan.slug if sub is not None and sub.plan is not None else None
    if not plan_allows_batches(slug):
        raise HTTPException(status_code=403, detail="Batch registration is not included in this plan.")

BATCH_MAX_FILES = 500
BATCH_MAX_ZIP_BYTES = 200 * 1024 * 1024
BATCH_MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024
BATCH_MAX_PDF_BYTES = 20 * 1024 * 1024
BATCH_MAX_COMPRESSION_RATIO = 100
BATCH_MAX_RECIPIENTS = 1000
BATCH_DRAFT_TTL_DAYS = 14
BATCH_HEARTBEAT_STALE_SECONDS = 120
BATCH_TEXT_CHAR_CAP = 200_000
BATCH_TEXT_PAGE_CAP = 12

# Tier 4 never auto-confirms. A person is only a candidate when all of these hold:
# - at least two shared name tokens, or one token of 5+ letters with a 1–2 character edit
# - exactly one token is missing, extra, or differently spelled
# - at most three people pass; if more pass, nobody is suggested
TIER4_MAX_CANDIDATES = 3
TIER4_MAX_EDIT = 2
TIER4_MIN_SHARED_TOKENS = 2
TIER4_SINGLE_TOKEN_MIN_LEN = 5
