import logging
import time
from dataclasses import asdict, dataclass, replace
from datetime import date, datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import config
from app.core.dates import paris
from app.models.key import Key
from app.services import billing_service, pack_service

logger = logging.getLogger("veilix.billing")

PACK = "pack"
PRO = "pro-annuel"
CHANGEABLE_STATUSES = ("trialing", "active")
AMOUNT_CHANGED = "AMOUNT_CHANGED"
NOTHING = "Ce changement d'offre n'est pas possible depuis votre abonnement actuel."
REFUSALS = {
    "settle": "Un paiement est en attente. Mettez votre carte à jour avant de changer d'offre.",
    "sold_out": "Le Pack de lancement est épuisé.",
}
REPEAT_WINDOW_SECONDS = 60


@dataclass(frozen=True)
class Account:
    subscription_id: str | None
    plan: str
    seat: int | None
    sold_out: bool


@dataclass(frozen=True)
class Change:
    current: str | None = None
    target: str | None = None
    scheduled: bool = False
    blocked: str | None = None
    price: int = 0
    credit: int = 0
    due: int = 0
    currency: str = "eur"
    effective_on: date | None = None
    next_charge_on: date | None = None
    ends_trial: bool = False
    resumes: bool = False
    seat: int | None = None


def _day(moment: datetime | None) -> date | None:
    return paris(moment).date() if moment else None


def _item(subscription: dict) -> dict:
    return subscription["items"]["data"][0]


def _offer(identifier: str) -> dict:
    found = next((offer for offer in billing_service.offers() if offer["id"] == identifier), None)
    if found is None:
        raise HTTPException(status_code=502, detail=billing_service.UNAVAILABLE)
    return found


def _keeps_free_period(account: Account, subscription: dict) -> bool:
    return subscription.get("status") == "trialing" and account.seat is not None


def _upgrade_timing(account: Account, subscription: dict) -> dict:
    if _keeps_free_period(account, subscription):
        return {}
    if subscription.get("status") == "trialing":
        return {"trial_end": "now"}
    return {"billing_cycle_anchor": "now"}


def _upgrade_quote(account: Account, subscription: dict) -> dict:
    timing = {
        "trial_end": "subscription_details[trial_end]",
        "billing_cycle_anchor": "subscription_details[billing_cycle_anchor][type]",
    }
    return billing_service._request("POST", "invoices/create_preview", {
        "customer": subscription["customer"],
        "subscription": subscription["id"],
        "subscription_details[items][0][id]": _item(subscription)["id"],
        "subscription_details[items][0][price]": config.STRIPE_PRICE_PACK_YEARLY,
        "subscription_details[proration_behavior]": "always_invoice",
        "subscription_details[cancel_at_period_end]": "false",
        **{timing[name]: value for name, value in _upgrade_timing(account, subscription).items()},
    })


def _to_pack(account: Account, subscription: dict, known: Change) -> Change:
    price = _offer(PACK)
    change = replace(known, target=PACK, price=price["amount"], currency=price["currency"])
    if known.blocked:
        return change
    if account.sold_out:
        return replace(change, blocked="sold_out")
    quote = _upgrade_quote(account, subscription)
    lines = (quote.get("lines") or {}).get("data") or []
    if _keeps_free_period(account, subscription):
        next_charge = billing_service._period_end(subscription)
    else:
        next_charge = datetime.fromtimestamp(max(int(line["period"]["end"]) for line in lines), timezone.utc).replace(tzinfo=None)
    return replace(
        change,
        due=int(quote["amount_due"]),
        credit=-sum(min(int(line.get("amount") or 0), 0) for line in lines),
        next_charge_on=_day(next_charge),
        ends_trial="trial_end" in _upgrade_timing(account, subscription),
    )


def _to_pro(subscription: dict, known: Change) -> Change:
    price = _offer(PRO)
    end = _day(billing_service._period_end(subscription))
    scheduled = billing_service.pack_kept_until(subscription) is not None
    return replace(known, target=PRO, scheduled=scheduled, price=price["amount"], currency=price["currency"], effective_on=end, next_charge_on=end)


def _read(account: Account, subscription: dict | None) -> Change:
    status = subscription.get("status") if subscription else None
    resumes = subscription is not None and billing_service.ends_at(subscription) is not None
    if subscription is None or status not in billing_service.ACCESS_STATUSES:
        return Change(resumes=resumes and status == "unpaid")
    known = Change(
        current=billing_service.offer_of(subscription),
        blocked=None if status in CHANGEABLE_STATUSES else "settle",
        resumes=resumes,
        seat=account.seat,
    )
    if known.current is None:
        return Change()
    return _to_pro(subscription, known) if known.current == PACK else _to_pack(account, subscription, known)


def _account(db: Session, key: Key) -> Account:
    if not billing_service.configured():
        raise HTTPException(status_code=503, detail=billing_service.CLOSED)
    if key.status == "suspended":
        raise HTTPException(status_code=403, detail="Clé suspendue")
    account = Account(
        subscription_id=key.stripe_subscription_id,
        plan=key.plan,
        seat=key.founder_number,
        sold_out=key.founder_number is None and pack_service.availability(db)["remaining"] <= 0,
    )
    db.commit()
    return account


def _subscription(account: Account) -> dict | None:
    return billing_service.subscription(account.subscription_id) if account.subscription_id else None


def state(db: Session, key: Key) -> dict:
    account = _account(db, key)
    known = _read(account, _subscription(account))
    if known.current == PACK and account.plan != PACK:
        _refresh(db, key, account.subscription_id)
        account = _account(db, key)
        known = _read(account, _subscription(account))
    return asdict(known)


def _update(subscription: dict, price: str, idempotency: str | None = None, **details: str) -> dict:
    return billing_service._request("POST", f"subscriptions/{subscription['id']}", {
        "items[0][id]": _item(subscription)["id"],
        "items[0][price]": price,
        "cancel_at_period_end": "false",
        "expand[0]": "latest_invoice.confirmation_secret",
        **details,
    }, idempotency=idempotency)


def _reprice_at_renewal(subscription: dict, price: str, pack_until: str, pack_price: str) -> None:
    marks = {billing_service.PACK_UNTIL_MARK: pack_until, billing_service.PACK_PRICE_MARK: pack_price}
    _update(subscription, price, proration_behavior="none", **{f"metadata[{name}]": value for name, value in marks.items()})


def _kept_pack_price(subscription: dict) -> str:
    kept = (subscription.get("metadata") or {}).get(billing_service.PACK_PRICE_MARK)
    return kept if billing_service.plan_of_price(kept) == PACK else config.STRIPE_PRICE_PACK_YEARLY


def _payment_state(updated: dict) -> dict:
    invoice = updated.get("latest_invoice") or {}
    secret = (invoice.get("confirmation_secret") or {}).get("client_secret") or ""
    intent = billing_service._request("GET", f"payment_intents/{secret.partition('_secret_')[0]}") if secret else {}
    if intent.get("status") == "requires_action":
        return {"status": "action", "client_secret": secret, "publishable_key": config.STRIPE_PUBLISHABLE_KEY}
    if intent.get("status") in ("processing", "succeeded"):
        return {"status": "pending"}
    if invoice.get("id"):
        billing_service._request("POST", f"invoices/{invoice['id']}/void")
    return {"status": "refused"}


def _upgrade(account: Account, subscription: dict, due: int) -> dict:
    timing = _upgrade_timing(account, subscription)
    if "billing_cycle_anchor" in timing:
        timing = {"billing_cycle_anchor[type]": timing["billing_cycle_anchor"]}
    latest = billing_service._identifier(subscription.get("latest_invoice"))
    reference = f"veilix-pack-{subscription['id']}-{latest}-{due}-{int(time.time()) // REPEAT_WINDOW_SECONDS}"
    updated = _update(
        subscription,
        config.STRIPE_PRICE_PACK_YEARLY,
        reference,
        proration_behavior="always_invoice",
        payment_behavior="pending_if_incomplete",
        **timing,
    )
    if billing_service.offer_of(updated) == PACK:
        return {"status": "done"}
    return _payment_state(updated)


def change(db: Session, key: Key, target: str, amount: int) -> dict:
    with billing_service.exclusive(db, key) as current:
        account = _account(db, current)
        subscription = _subscription(account)
        known = _read(account, subscription)
        if known.current is None:
            raise HTTPException(status_code=409, detail=NOTHING)
        if target == known.current and not known.scheduled or target == PRO and known.scheduled:
            return {"status": "done"}
        if known.blocked:
            raise HTTPException(status_code=409, detail=REFUSALS[known.blocked])
        if known.current == PACK and account.plan != PACK:
            _refresh(db, current, subscription["id"])
        result = {"status": "done"}
        if target == PACK and known.scheduled:
            _reprice_at_renewal(subscription, _kept_pack_price(subscription), "", "")
        elif target != known.target:
            raise HTTPException(status_code=409, detail=NOTHING)
        elif target == PRO:
            _reprice_at_renewal(subscription, config.STRIPE_PRICE_PRO_YEARLY, str(int(_item(subscription)["current_period_end"])), billing_service._price_of(subscription) or "")
        elif amount != known.due:
            raise HTTPException(status_code=409, detail=AMOUNT_CHANGED)
        elif not billing_service.sales_open():
            raise HTTPException(status_code=503, detail=billing_service.CLOSED)
        else:
            result = _upgrade(account, subscription, known.due)
        if result["status"] == "done":
            _refresh(db, current, subscription["id"])
            if target == PACK and current.subscription_status == "canceled":
                return {"status": "sold_out"}
        return result


def _refresh(db: Session, key: Key, subscription_id: str) -> None:
    try:
        billing_service._refresh_subscription(db, key, subscription_id)
    except HTTPException:
        db.rollback()
        logger.error("Compte non actualisé après un changement d'offre : l'événement Stripe prendra le relais.")
