import logging
import re
import unicodedata
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import AfterValidator, BaseModel, EmailStr, Field
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core import config, rate_limit
from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.models.key import Key
from app.routes.beta import get_existing_key
from app.services import billing_service, cancellation_service, pack_service, plan_change_service, withdrawal_service
from app.services.beta_service import mailbox

logger = logging.getLogger("veilix.billing")

router = APIRouter(prefix="/billing", tags=["Paiement"])

MAX_WEBHOOK_BYTES = 1024 * 1024
WITHDRAWAL_RECEIPTS_PER_DAY = 100
WITHDRAWAL_FORMS_PER_ADDRESS = 20
WITHDRAWAL_FORMS_PER_DAY = 2000
CANCELLATION_FORMS_PER_DAY = 2000

limit_creations = ip_limit("billing-checkout", 20, 3600)


NAME_MAX = 100
NAME_PARTS = re.compile(r"(?:[ ,'’-]|\.(?= |$))+")


def _person_name(value: str) -> str:
    name = value.strip()
    letters = NAME_PARTS.sub("", name)
    if not letters or len(name) > NAME_MAX or any(unicodedata.category(character)[0] not in "LM" for character in letters):
        raise ValueError("Nom invalide")
    return name


OfferId = Literal["pro-mensuel", "pro-annuel", "pack"]


class WithdrawalStatement(BaseModel):
    name: Annotated[str, AfterValidator(_person_name)]
    email: EmailStr


class WithdrawalRequest(WithdrawalStatement):
    payment_email: EmailStr
    offer: OfferId
    subscribed_on: date


class WithdrawalState(BaseModel):
    eligible: bool
    reason: Literal["none", "ended", "expired", "received"] | None = None
    offer: OfferId | None = None
    subscribed_on: date | None = None
    last_day: date | None = None
    refundable: int = 0
    currency: str | None = None


class WithdrawalResult(BaseModel):
    status: Literal["done", "received"]
    submitted_at: str
    refunded: int
    currency: str
    receipt_sent: bool


class CancellationRequest(BaseModel):
    name: Annotated[str, AfterValidator(_person_name)]
    payment_email: EmailStr
    reference: Annotated[str, Field(max_length=80, pattern=r"^[A-Za-z0-9_-]*$")] = ""


class CancellationLink(BaseModel):
    token: Annotated[str, Field(max_length=400)]


class CancellationReceived(BaseModel):
    status: Literal["received"] = "received"


class CancellationState(BaseModel):
    state: Literal["active", "ending", "ended"]
    reference: str
    offer: OfferId | None = None
    ends_on: date | None = None
    payment_pending: bool = False


class CheckoutRequest(BaseModel):
    plan: Literal["pro", "pack"] = "pro"
    interval: Literal["monthly", "yearly"] = "yearly"
    lang: Literal["fr", "en"] = "fr"
    renew: bool = False


class PortalRequest(BaseModel):
    cancel: bool = False


class Offer(BaseModel):
    id: Literal["pro-mensuel", "pro-annuel", "pack"]
    plan: Literal["pro", "pack"]
    interval: Literal["monthly", "yearly"]
    amount: int
    currency: str


class PackSeats(BaseModel):
    total: int
    taken: int
    remaining: int


class Offers(BaseModel):
    open: bool
    custom_domains: bool
    pack: PackSeats
    offers: list[Offer]


class SessionState(BaseModel):
    status: Literal["open", "complete", "expired"]
    access: bool
    subscription_status: str | None = None
    closed: Literal["sold_out", "trial_used", "ended"] | None = None


class BillingStatus(BaseModel):
    open: bool
    subscription_status: str | None = None
    period_end: str | None = None
    can_manage: bool = False
    publishable_key: str | None = None


class PlanChange(BaseModel):
    current: OfferId | None = None
    target: Literal["pack", "pro-annuel"] | None = None
    scheduled: bool = False
    blocked: Literal["settle", "sold_out"] | None = None
    price: int = 0
    credit: int = 0
    due: int = 0
    currency: str = "eur"
    effective_on: date | None = None
    next_charge_on: date | None = None
    ends_trial: bool = False
    resumes: bool = False
    seat: int | None = None


class PlanChangeRequest(BaseModel):
    target: Literal["pack", "pro-annuel"]
    amount: Annotated[int, Field(ge=0, le=1_000_000)] = 0


class PlanChangeResult(BaseModel):
    status: Literal["done", "action", "pending", "refused", "sold_out"]
    client_secret: str | None = None
    publishable_key: str | None = None


@router.get("/status", response_model=BillingStatus, dependencies=[Depends(ip_limit("billing-status", 60, 60))])
def status(key: Key = Depends(get_existing_key)):
    return BillingStatus(
        open=billing_service.sales_open(),
        subscription_status=key.subscription_status,
        period_end=key.billing_period_end.isoformat() if key.billing_period_end else None,
        can_manage=bool(key.stripe_customer_id) and billing_service.configured(),
        publishable_key=config.STRIPE_PUBLISHABLE_KEY if billing_service.configured() else None,
    )


@router.get("/offres", response_model=Offers, dependencies=[Depends(ip_limit("billing-offers", 120, 60))])
def offres(db: Session = Depends(get_db)):
    offers = [Offer(**offre) for offre in billing_service.offers()]
    return Offers(
        open=billing_service.sales_open(),
        custom_domains=config.CUSTOM_DOMAINS_ENABLED,
        pack=PackSeats(**pack_service.availability(db)),
        offers=offers,
    )


@router.post("/checkout", dependencies=[Depends(ip_limit("billing-prepare", 120, 3600))])
def checkout(body: CheckoutRequest, request: Request, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return billing_service.checkout_session(db, key, body.plan, body.interval, lang=body.lang, renew=body.renew, before_creation=lambda: limit_creations(request))


@router.get("/session/{session_id}", response_model=SessionState, dependencies=[Depends(ip_limit("billing-session", 60, 60))])
def session_state(session_id: str, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return billing_service.session_state(db, key, session_id)


@router.post("/portal", dependencies=[Depends(ip_limit("billing-portal", 20, 3600))])
def portal(body: PortalRequest | None = None, key: Key = Depends(get_existing_key)):
    return {"url": billing_service.portal_url(key, cancel=body is not None and body.cancel)}


@router.get("/changement", response_model=PlanChange, dependencies=[Depends(ip_limit("billing-change-state", 60, 60))])
def plan_change_state(key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return plan_change_service.state(db, key)


@router.post("/changement", response_model=PlanChangeResult, dependencies=[Depends(ip_limit("billing-change", 20, 3600))])
def change_plan(body: PlanChangeRequest, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return plan_change_service.change(db, key, body.target, body.amount)


@router.get("/retractation", response_model=WithdrawalState, dependencies=[Depends(ip_limit("withdraw-state", 30, 60))])
def withdrawal_state(key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return withdrawal_service.state(db, key)


@router.post("/retractation", response_model=WithdrawalResult, dependencies=[Depends(ip_limit("withdraw", 10, 3600))])
def withdraw(body: WithdrawalStatement, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return withdrawal_service.withdraw(db, key, body.name, str(body.email))


@router.post("/retractation/demande", response_model=WithdrawalResult, dependencies=[Depends(ip_limit("withdraw-form", 5, 3600)), Depends(ip_limit("withdraw-form-day", WITHDRAWAL_FORMS_PER_ADDRESS, 24 * 3600))])
def withdraw_without_key(body: WithdrawalRequest, background: BackgroundTasks):
    rate_limit.hit("withdraw-email", mailbox(str(body.email)), 3, 24 * 3600, "Une demande a déjà été envoyée pour cette adresse. Écrivez à support@veilix.fr.")
    rate_limit.hit("withdraw-all", "all", WITHDRAWAL_FORMS_PER_DAY, 24 * 3600, "Trop de demandes aujourd'hui. Écrivez à support@veilix.fr : votre demande sera traitée.")
    later = background.add_task if rate_limit.record("withdraw-receipts", "all", 24 * 3600) > WITHDRAWAL_RECEIPTS_PER_DAY else None
    return withdrawal_service.request_without_key(body.name, str(body.email), str(body.payment_email), body.offer, body.subscribed_on, later)


@router.post("/resiliation/demande", response_model=CancellationReceived, dependencies=[Depends(ip_limit("cancel-form", 5, 3600)), Depends(ip_limit("cancel-form-day", 20, 24 * 3600))])
def request_cancellation(body: CancellationRequest, background: BackgroundTasks):
    cancellation_service.require_open()
    address = str(body.payment_email)
    rate_limit.hit("cancel-email", mailbox(address), 3, 24 * 3600, "Une demande a déjà été envoyée pour cette adresse. Écrivez à support@veilix.fr.")
    rate_limit.hit("cancel-all", "all", CANCELLATION_FORMS_PER_DAY, 24 * 3600, "Trop de demandes aujourd'hui. Écrivez à support@veilix.fr : votre demande sera traitée.")
    background.add_task(cancellation_service.request_link, body.name, address, body.reference)
    return CancellationReceived()


@router.post("/resiliation/apercu", response_model=CancellationState, dependencies=[Depends(ip_limit("cancel-preview", 30, 60))])
def preview_cancellation(body: CancellationLink, db: Session = Depends(get_db)):
    return cancellation_service.preview(db, body.token)


@router.post("/resiliation", response_model=CancellationState, dependencies=[Depends(ip_limit("cancel-confirm", 20, 3600))])
def confirm_cancellation(body: CancellationLink, db: Session = Depends(get_db)):
    return cancellation_service.confirm(db, body.token)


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
