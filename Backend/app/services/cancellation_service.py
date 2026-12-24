import hashlib
import hmac
import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.dates import paris
from app.db.session import SessionLocal
from app.models.key import Key
from app.services import billing_service, email_service

logger = logging.getLogger("veilix.billing")

TOKEN_DAYS = 7
SIGNATURE_LENGTH = 64
PAYER_LENGTH = 32
TOKEN_PATTERN = re.compile(rf"(sub_[A-Za-z0-9_]{{1,200}})\.([0-9]{{1,12}})\.([0-9a-f]{{{PAYER_LENGTH}}})\.([0-9a-f]{{{SIGNATURE_LENGTH}}})")
UNKNOWN_REPLIES_PER_DAY = 100
DAY_SECONDS = 24 * 3600
ACTIVE, ENDING, ENDED = "active", "ending", "ended"


@dataclass(frozen=True)
class Link:
    subscription_id: str
    payer: str
    issued: datetime


def _sign(payload: str) -> str:
    if not config.HMAC_SECRET:
        raise RuntimeError("HMAC_SECRET manquante dans les variables d'environnement.")
    return hmac.new(config.HMAC_SECRET.encode(), f"resiliation:{payload}".encode(), hashlib.sha256).hexdigest()


def _timestamp(moment: datetime) -> int:
    return int(moment.replace(tzinfo=timezone.utc).timestamp())


def _payer(address: str) -> str:
    return _sign(f"payeur:{address.lower()}")[:PAYER_LENGTH]


def make_token(subscription_id: str, address: str, now: datetime | None = None) -> str:
    expires = _timestamp((now or billing_service._now()) + timedelta(days=TOKEN_DAYS, seconds=1))
    payload = f"{subscription_id}.{expires}.{_payer(address)}"
    return f"{payload}.{_sign(payload)}"


def _read(token: str) -> Link:
    match = TOKEN_PATTERN.fullmatch(token.strip())
    if not match or not hmac.compare_digest(_sign(f"{match[1]}.{match[2]}.{match[3]}"), match[4]):
        raise HTTPException(status_code=400, detail="LINK_INVALID")
    expires = int(match[2])
    if expires < _timestamp(billing_service._now()):
        raise HTTPException(status_code=400, detail="LINK_EXPIRED")
    issued = datetime.fromtimestamp(expires, timezone.utc).replace(tzinfo=None) - timedelta(days=TOKEN_DAYS)
    return Link(subscription_id=match[1], payer=match[3], issued=issued)


def require_open() -> None:
    if not billing_service.configured():
        raise HTTPException(status_code=503, detail=billing_service.CLOSED)


def _day(moment: datetime | None) -> date | None:
    return paris(moment).date() if moment else None


def _state(subscription_id: str, subscription: dict | None) -> dict:
    if subscription is None or subscription.get("status") in billing_service.ENDED_STATUSES:
        return {"state": ENDED, "reference": subscription_id}
    ending = billing_service.ends_at(subscription)
    return {
        "state": ENDING if ending else ACTIVE,
        "reference": subscription_id,
        "offer": billing_service.offer_of(subscription),
        "ends_on": _day(ending or billing_service._period_end(subscription)),
        "payment_pending": subscription.get("status") in ("past_due", "unpaid"),
    }


def _current(db: Session, link: Link) -> dict:
    subscription = billing_service.subscription(link.subscription_id)
    current = _state(link.subscription_id, subscription)
    if current["state"] == ENDED:
        return current
    moved = not hmac.compare_digest(_payer(billing_service.customer_email(subscription.get("customer"))), link.payer)
    if moved or (current["state"] == ACTIVE and billing_service.changed_since(db, link.subscription_id, link.issued)):
        raise HTTPException(status_code=400, detail="LINK_EXPIRED")
    return current


def preview(db: Session, token: str) -> dict:
    require_open()
    return _current(db, _read(token))


def confirm(db: Session, token: str) -> dict:
    require_open()
    link = _read(token)
    subscription_id = link.subscription_id
    current = _current(db, link)
    if current["state"] != ACTIVE:
        return current
    changed = billing_service.cancel_at_period_end(subscription_id)
    for key in billing_service.locked_keys(db, Key.stripe_subscription_id == subscription_id):
        try:
            billing_service._refresh_subscription(db, key, subscription_id)
            db.commit()
        except HTTPException:
            db.rollback()
            logger.error("Compte non actualisé après une résiliation : le message de Stripe le fera.")
    return _state(subscription_id, changed)


def _contracts(address: str) -> list[dict]:
    customers = billing_service.customers_by_email(address)[:billing_service.RELATED_CUSTOMERS_MAX]
    listed = [item for customer in customers for item in billing_service._list("subscriptions", customer=customer, status="all")]
    skipped = billing_service.ENDED_STATUSES + billing_service.NEVER_PAID_STATUSES
    return [item for item in listed if item.get("status") not in skipped]


def _send_links(address: str) -> bool:
    contracts = _contracts(address)
    if contracts:
        states = [_state(item["id"], item) for item in contracts]
        with SessionLocal() as db:
            for state in states:
                if state["state"] == ACTIVE:
                    billing_service.settle_resumed(db, state["reference"])
        email_service.send_cancellation_links(address, [(state, make_token(state["reference"], address) if state["state"] == ACTIVE else None) for state in states], TOKEN_DAYS)
    return bool(contracts)


def request_link(name: str, address: str, reference: str) -> None:
    unknown = False
    try:
        if _send_links(address):
            return
        unknown = True
    except Exception as exc:
        logger.error("Lien de résiliation non envoyé : %s", type(exc).__name__)
    try:
        email_service.send_cancellation_to_support(name, address, reference)
        if unknown and rate_limit.record("cancel-unknown", "all", DAY_SECONDS) <= UNKNOWN_REPLIES_PER_DAY:
            email_service.send_cancellation_not_found(address)
    except Exception as exc:
        logger.error("Suite d'une demande de résiliation incomplète : %s", type(exc).__name__)
