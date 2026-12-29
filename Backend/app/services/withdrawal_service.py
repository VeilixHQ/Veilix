import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.dates import paris
from app.core.envelope import contact_of
from app.models.key import Key
from app.services import billing_service, email_service
from app.services.key_service import lock_presented_key

logger = logging.getLogger("veilix.billing")

WITHDRAWAL_DAYS = 14
HANDLING_DAYS = 30
FIXED_HOLIDAYS = {(1, 1), (5, 1), (5, 8), (7, 14), (8, 15), (11, 1), (11, 11), (12, 25)}
EASTER_HOLIDAYS = (1, 39, 50)
NOTHING = "Aucun abonnement en cours à rétracter."
EXPIRED = "Le délai de rétractation est terminé. Vous pouvez résilier depuis vos paramètres."
RECEIVED = "Votre rétractation est déjà reçue : notre équipe termine le traitement."
NOT_SENT = "Votre demande n'a pas pu être transmise. Réessayez ou écrivez à support@veilix.fr."
REFUSALS = {"expired": EXPIRED, "received": RECEIVED}


@dataclass(frozen=True)
class Declaration:
    name: str
    email: str
    submitted_at: datetime
    offer: str | None = None
    subscribed_on: date | None = None


@dataclass(frozen=True)
class Contract:
    subscription_id: str
    offer: str | None
    subscribed_on: date
    last_day: date
    dues: tuple[tuple[dict, int], ...]
    listed: frozenset[str]
    ended: bool
    handed_over: bool
    upgraded_on: date | None


@dataclass(frozen=True)
class Payment:
    invoice_id: str
    intent: str | None
    remaining: int
    attempts: int
    currency: str


@dataclass
class Progress:
    canceled: bool = False
    refunded: int = 0
    currency: str = "eur"
    failed: list[str] = field(default_factory=list)
    repeated: bool = False


def _easter(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d, e = divmod(b, 4)
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    month, day = divmod(h + m - 7 * n + 114, 31)
    return date(year, month, day + 1)


def _day_off(day: date) -> bool:
    if day.weekday() >= 5 or (day.month, day.day) in FIXED_HOLIDAYS:
        return True
    return (day - _easter(day.year)).days in EASTER_HOLIDAYS


def last_day(start: date) -> date:
    day = start + timedelta(days=WITHDRAWAL_DAYS)
    while _day_off(day):
        day += timedelta(days=1)
    return day


def _local_day(timestamp) -> date:
    return paris(datetime.fromtimestamp(int(timestamp), timezone.utc).replace(tzinfo=None)).date()


def _require_open() -> None:
    if not billing_service.configured():
        raise HTTPException(status_code=503, detail=billing_service.CLOSED)


def contract_of(subscription_id: str | None, now: datetime) -> Contract | None:
    if not subscription_id:
        return None
    subscription = billing_service.subscription(subscription_id)
    if subscription is None:
        return None
    created = int(subscription.get("start_date") or subscription["created"])
    limit = last_day(_local_day(created))
    invoices = billing_service.paid_invoices(subscription["id"])
    dues = [(invoice, int(invoice["amount_paid"])) for invoice in invoices]
    upgrade = billing_service.last_upgrade(invoices)
    if upgrade is not None and paris(now).date() > limit:
        created = billing_service.issued_at(upgrade)
        limit = last_day(_local_day(created))
        dues = billing_service.upgrade_dues(invoices, upgrade)
    elif upgrade is not None:
        limit = max(limit, last_day(_local_day(billing_service.issued_at(upgrade))))
    return Contract(
        subscription_id=subscription["id"],
        offer=billing_service.offer_of(subscription),
        subscribed_on=_local_day(created),
        last_day=limit,
        dues=tuple(dues),
        listed=frozenset(invoice["id"] for invoice in invoices),
        ended=subscription.get("status") in billing_service.ENDED_STATUSES,
        handed_over=(subscription.get("metadata") or {}).get(billing_service.WITHDRAWAL_MARK) == billing_service.HANDED_TO_SUPPORT,
        upgraded_on=_local_day(billing_service.issued_at(upgrade)) if upgrade is not None else None,
    )


def _payment(invoice: dict, due: int) -> Payment:
    balance = billing_service.balance_of(invoice)
    return Payment(
        invoice_id=invoice["id"],
        intent=balance.intent,
        remaining=billing_service.still_due(invoice, due, balance),
        attempts=balance.attempts,
        currency=invoice.get("currency") or "eur",
    )


def _payments(contract: Contract) -> list[Payment]:
    return [_payment(invoice, due) for invoice, due in contract.dues]


def _in_hand(contract: Contract, now: datetime) -> bool:
    if not contract.ended or not contract.handed_over or paris(now).date() > contract.last_day + timedelta(days=HANDLING_DAYS):
        return False
    try:
        return any(payment.remaining for payment in _payments(contract))
    except HTTPException:
        return True


def _refusal(contract: Contract | None, now: datetime) -> str | None:
    if contract is None:
        return "none"
    if _in_hand(contract, now):
        return "received"
    if paris(now).date() > contract.last_day:
        return "none" if contract.ended else "expired"
    if contract.ended and not any(payment.remaining for payment in _payments(contract)):
        return "ended"
    return None


def state(db: Session, key: Key) -> dict:
    _require_open()
    subscription_id = key.stripe_subscription_id
    db.commit()
    now = billing_service._now()
    contract = contract_of(subscription_id, now)
    reason = _refusal(contract, now)
    if contract is None or reason in ("none", "ended", "received"):
        return {"eligible": False, "reason": reason}
    payments = _payments(contract) if reason is None else []
    return {
        "eligible": reason is None,
        "reason": reason,
        "offer": contract.offer,
        "subscribed_on": contract.subscribed_on,
        "last_day": contract.last_day,
        "refundable": sum(payment.remaining for payment in payments),
        "currency": payments[0].currency if payments else "eur",
    }


def _refund(invoice: dict, due: int, progress: Progress) -> None:
    try:
        payment = _payment(invoice, due)
        progress.currency = payment.currency
        if not payment.remaining:
            return
        reference = f"veilix-retractation-{payment.invoice_id}-{payment.remaining}-{payment.attempts}"
        done = payment.intent and billing_service.refund(payment.intent, payment.remaining, idempotency=reference, waits=billing_service.REFUND_IN_PROGRESS_WAITS)
    except HTTPException:
        done = False
    if done:
        progress.refunded += payment.remaining
    else:
        progress.failed.append(invoice["id"])


def _refund_all(contract: Contract, customer: str | None, dues: list[tuple[dict, int]], progress: Progress) -> None:
    try:
        if not billing_service.claim_withdrawal(customer, contract.subscription_id):
            progress.repeated = True
            progress.failed = [invoice["id"] for invoice, due in dues if _payment(invoice, due).remaining]
            return
    except HTTPException:
        progress.failed = [invoice["id"] for invoice, _ in dues]
        return
    for invoice, due in dues:
        _refund(invoice, due, progress)


def _end(contract: Contract, key_id: int, customer: str | None, progress: Progress) -> None:
    billing_service._cancel(contract.subscription_id)
    progress.canceled = True
    billing_service.forget_prepared(key_id)
    late = [(invoice, int(invoice["amount_paid"])) for invoice in billing_service.paid_invoices(contract.subscription_id) if invoice["id"] not in contract.listed]
    dues = [*contract.dues, *late]
    if dues:
        _refund_all(contract, customer, dues, progress)


def _refresh(db: Session, key: Key, subscription_id: str) -> None:
    try:
        billing_service._refresh_subscription(db, key, subscription_id)
    except Exception as exc:
        db.rollback()
        logger.error("Compte non actualisé après une rétractation : %s", type(exc).__name__)


def _acknowledge(declaration: Declaration, refunded: int | None, currency: str, to_email: str | None = None) -> bool:
    try:
        email_service.send_withdrawal_receipt(declaration, refunded, currency, to_email)
    except Exception as exc:
        logger.error("Envoi de l'accusé de réception de rétractation impossible : %s", type(exc).__name__)
        return False
    return True


def _holder_address(key: Key, customer: str | None) -> str:
    try:
        return (contact_of(key) if key.contact_email else None) or billing_service.customer_email(customer)
    except Exception as exc:
        logger.error("Adresse du titulaire illisible pour une rétractation : %s", type(exc).__name__)
        return ""


def _acknowledge_all(db: Session, key: Key, customer: str | None, declaration: Declaration, refunded: int | None, currency: str) -> bool:
    holder = _holder_address(key, customer)
    db.commit()
    if holder and holder.lower() != declaration.email.lower():
        _acknowledge(declaration, refunded, currency, holder)
    return _acknowledge(declaration, refunded, currency)


def _alert_support(declaration: Declaration, reference: str, progress: Progress | None = None) -> bool:
    try:
        email_service.send_withdrawal_to_support(declaration, reference, progress)
    except Exception as exc:
        logger.error("Rétractation à traiter à la main non transmise au support : %s", type(exc).__name__)
        return False
    return True


def _hand_over(subscription_id: str, customer: str | None) -> None:
    try:
        billing_service.mark_withdrawn(subscription_id, customer, billing_service.HANDED_TO_SUPPORT)
    except HTTPException:
        logger.error("Rétractation transmise au support mais non notée dans Stripe.")


def _result(status: str, declaration: Declaration, receipt_sent: bool, refunded: int = 0, currency: str = "eur") -> dict:
    return {"status": status, "submitted_at": f"{declaration.submitted_at.isoformat(timespec='seconds')}Z", "refunded": refunded, "currency": currency, "receipt_sent": receipt_sent}


def withdraw(db: Session, key: Key, name: str, email: str) -> dict:
    _require_open()
    now = billing_service._now()
    key_id, presented, subscription_id, customer = key.id, key.key_id, key.stripe_subscription_id, key.stripe_customer_id
    db.commit()
    declaration = Declaration(name=name, email=email, submitted_at=now)
    progress = Progress()
    complete = False
    try:
        contract = contract_of(subscription_id, now)
        reason = _refusal(contract, now)
        if reason:
            raise HTTPException(status_code=409, detail=REFUSALS.get(reason, NOTHING))
        declaration = Declaration(name=name, email=email, submitted_at=now, offer=contract.offer, subscribed_on=contract.subscribed_on)
        lock_presented_key(db, key, presented)
        db.commit()
        _end(contract, key_id, customer, progress)
        complete = not progress.failed
    except HTTPException as exc:
        if exc.status_code in (401, 409):
            raise
    except Exception as exc:
        logger.error("Rétractation interrompue : %s", type(exc).__name__)
    if progress.canceled:
        _refresh(db, key, subscription_id)
        db.commit()
    if complete:
        receipt = _acknowledge_all(db, key, customer, declaration, progress.refunded, progress.currency)
        return _result("done", declaration, receipt, progress.refunded, progress.currency)
    logger.error("Rétractation reçue mais non terminée : à traiter à la main.")
    if not _alert_support(declaration, f"Abonnement Stripe : {subscription_id}", progress):
        raise HTTPException(status_code=502, detail=NOT_SENT)
    if progress.canceled:
        _hand_over(subscription_id, customer)
    return _result("received", declaration, _acknowledge_all(db, key, customer, declaration, None, "eur"))


def _acknowledge_payer(declaration: Declaration) -> None:
    try:
        known = bool(billing_service.customers_by_email(declaration.email))
    except HTTPException:
        known = False
    if known:
        _acknowledge(declaration, None, "eur")


def request_without_key(name: str, email: str, payment_email: str, offer: str, subscribed_on: date, later: Callable | None = None) -> dict:
    _require_open()
    declaration = Declaration(name=name, email=email, submitted_at=billing_service._now(), offer=offer, subscribed_on=subscribed_on)
    reference = f"E-mail utilisé pour le paiement : {payment_email}\n    Demande envoyée sans clé : identité non vérifiée"
    same_address = email.lower() == payment_email.lower()
    if later and same_address:
        reference += "\n    Accusé de réception envoyé automatiquement si un client Stripe porte cette adresse : sinon, à envoyer au client"
    elif later:
        reference += "\n    Accusé de réception non envoyé : à envoyer au client"
    if not _alert_support(declaration, reference):
        raise HTTPException(status_code=502, detail=NOT_SENT)
    if later and same_address:
        later(_acknowledge_payer, declaration)
    return _result("received", declaration, not later and _acknowledge(declaration, None, "eur"))
