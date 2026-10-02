"""External payment provider webhooks (Stripe, etc.)."""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.responses import success_response
from app.services.payment_service import card_payments_configured, handle_stripe_webhook

logger = logging.getLogger(__name__)

router = APIRouter()


@router.post("/stripe")
async def stripe_webhook(request: Request, db: Session = Depends(get_db)):
    if not card_payments_configured():
        raise HTTPException(status_code=503, detail="Card payments are not enabled")

    payload = await request.body()
    signature = request.headers.get("stripe-signature")

    try:
        result = handle_stripe_webhook(db, payload, signature)
    except HTTPException:
        # Re-raise FastAPI validation errors (bad payload / signature) as-is
        raise
    except Exception as e:
        import logging; logging.getLogger(__name__).error("Unhandled exception: %s", e, exc_info=True)
        # Q20 fix: any unexpected exception during fulfillment must produce a
        # non-2xx response so Stripe will retry the webhook delivery.
        logger.exception("Stripe webhook processing failed — returning 500 for retry")
        raise HTTPException(status_code=500, detail="Webhook processing failed. Stripe will retry.")

    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
