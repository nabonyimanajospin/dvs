"""External payment provider webhooks (Stripe, etc.)."""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.responses import success_response
from app.services.payment_service import card_payments_configured, handle_stripe_webhook

router = APIRouter()


@router.post("/stripe")
async def stripe_webhook(request: Request, db: Session = Depends(get_db)):
    if not card_payments_configured():
        raise HTTPException(status_code=503, detail="Card payments are not enabled")

    payload = await request.body()
    signature = request.headers.get("stripe-signature")
    result = handle_stripe_webhook(db, payload, signature)
    return success_response(
        data=result,
        request_id=getattr(request.state, "request_id", None),
    )
