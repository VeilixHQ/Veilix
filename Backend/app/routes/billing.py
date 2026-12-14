import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.models.key import Key
from app.routes.beta import get_existing_key
from app.services import billing_service

logger = logging.getLogger("veilix.billing")

router = APIRouter(prefix="/billing", tags=["Paiement"])

MAX_WEBHOOK_BYTES = 1024 * 1024


class CheckoutRequest(BaseModel):
    plan: Literal["pro", "pack"] = "pro"
    interval: Literal["monthly", "yearly"] = "yearly"


class BillingStatus(BaseModel):
    open: bool
    subscription_status: str | None = None
    period_end: str | None = None
    can_manage: bool = False


@router.get("/status", response_model=BillingStatus, dependencies=[Depends(ip_limit("billing-status", 60, 60))])
def status(key: Key = Depends(get_existing_key)):
    return BillingStatus(
        open=billing_service.configured(),
        subscription_status=key.subscription_status,
        period_end=key.billing_period_end.isoformat() if key.billing_period_end else None,
        can_manage=bool(key.stripe_customer_id) and billing_service.configured(),
    )


@router.post("/checkout", dependencies=[Depends(ip_limit("billing-checkout", 20, 3600))])
def checkout(body: CheckoutRequest, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return {"url": billing_service.checkout_url(db, key, body.plan, body.interval)}


@router.post("/portal", dependencies=[Depends(ip_limit("billing-portal", 20, 3600))])
def portal(key: Key = Depends(get_existing_key)):
    return {"url": billing_service.portal_url(key)}


@router.post("/webhook")
async def webhook(request: Request, db: Session = Depends(get_db)):
    announced = request.headers.get("content-length", "")
    if announced.isdigit() and int(announced) > MAX_WEBHOOK_BYTES:
        raise HTTPException(status_code=413, detail="Requete trop volumineuse")
    chunks = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_WEBHOOK_BYTES:
            raise HTTPException(status_code=413, detail="Requete trop volumineuse")
        chunks.append(chunk)
    payload = b"".join(chunks)
    event = billing_service.verify_event(payload, request.headers.get("stripe-signature"))
    try:
        result = await run_in_threadpool(billing_service.handle_event, db, event)
    except HTTPException:
        raise
    except Exception as exc:
        logger.error("Traitement de l'événement Stripe impossible : %s", type(exc).__name__)
        raise HTTPException(status_code=500, detail="Traitement impossible")
    return {"status": result}
