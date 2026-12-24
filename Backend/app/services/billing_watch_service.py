import logging
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.models.key import Key
from app.services import billing_service, email_service

logger = logging.getLogger("veilix.billing")

OVERDUE = timedelta(hours=2)
REFUND_LOOKBACK = timedelta(days=1)
HOUR_SECONDS = 3600
RECHECK_SECONDS = 6 * HOUR_SECONDS
ALERT_ONCE_SECONDS = 2 * 24 * HOUR_SECONDS
BILLED_STATUSES = (*billing_service.ACCESS_STATUSES, "unpaid")


def _refused_for_good(error: HTTPException) -> bool:
    return isinstance(error, billing_service.StripeRefused) and not error.temporary


def _alert_once(scope: str, reference: str, send) -> bool:
    if rate_limit.count(scope, reference, ALERT_ONCE_SECONDS):
        return False
    try:
        send()
    except Exception as exc:
        logger.error("Alerte de paiement non envoyée au support : %s", type(exc).__name__)
        return False
    rate_limit.record(scope, reference, ALERT_ONCE_SECONDS)
    return True


def reconcile(db: Session, now: datetime) -> int:
    if not billing_service.configured():
        return 0
    checked = 0
    overdue = (Key.subscription_status.in_(billing_service.ACCESS_STATUSES), Key.stripe_subscription_id.isnot(None), Key.billing_period_end <= now - OVERDUE)
    for key in billing_service.locked_keys(db, *overdue):
        account, subscription_id = str(key.id), key.stripe_subscription_id
        if rate_limit.count("billing-check", account, RECHECK_SECONDS):
            db.commit()
            continue
        try:
            billing_service._refresh_subscription(db, key, subscription_id)
        except HTTPException as exc:
            db.rollback()
            if not _refused_for_good(exc):
                logger.error("Relecture des abonnements interrompue : à reprendre.")
                break
            _alert_once("billing-missing", subscription_id, lambda: email_service.send_missing_subscription_to_support(subscription_id, int(account)))
        else:
            checked += 1
        rate_limit.record("billing-check", account, RECHECK_SECONDS)
    return checked


def _still_active(refund: dict) -> tuple[dict, dict] | None:
    for invoice, subscription in billing_service.paid_subscriptions(refund["payment_intent"]):
        if subscription.get("status") in BILLED_STATUSES and not billing_service.ends_at(subscription) and int(invoice.get("amount_paid") or 0) > 0 and not billing_service.balance_of(invoice).remaining:
            return invoice, subscription
    return None


def alert_refunds(db: Session, now: datetime) -> int:
    if not billing_service.configured() or rate_limit.count("refund-watch", "all", HOUR_SECONDS):
        return 0
    since = int((now - REFUND_LOOKBACK).replace(tzinfo=timezone.utc).timestamp())
    refunds = billing_service._list("refunds", **{"created[gte]": str(since)})
    flagged = 0
    for intent, refund in {item["payment_intent"]: item for item in refunds if item.get("payment_intent") and item.get("status") not in billing_service.FAILED_REFUNDS}.items():
        if rate_limit.count("refund-flagged", intent, ALERT_ONCE_SECONDS):
            continue
        found = _still_active(refund)
        if found:
            invoice, subscription = found
            flagged += _alert_once("refund-flagged", intent, lambda: email_service.send_refunded_subscription_to_support(subscription["id"], invoice["id"], int(invoice["amount_paid"]), invoice.get("currency") or "eur"))
    rate_limit.record("refund-watch", "all", HOUR_SECONDS)
    return flagged


def pause_suspended(db: Session, now: datetime) -> int:
    if not billing_service.configured():
        return 0
    paused = 0
    for key in billing_service.locked_keys(db, Key.status == "suspended", Key.stripe_subscription_id.isnot(None), Key.subscription_status.in_(BILLED_STATUSES)):
        account = str(key.id)
        if not rate_limit.count("billing-paused", account, HOUR_SECONDS):
            try:
                subscription = billing_service.subscription(key.stripe_subscription_id)
                paused += bool(subscription and billing_service.align_collection(key, subscription))
                rate_limit.record("billing-paused", account, HOUR_SECONDS)
            except HTTPException:
                logger.error("Prélèvements d'un compte suspendu non arrêtés, compte %d : à reprendre.", key.id)
        db.commit()
    return paused
