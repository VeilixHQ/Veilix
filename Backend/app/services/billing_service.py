import hashlib
import hmac
import json
import logging
import re
import threading
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException
from sqlalchemy import and_, or_, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app import plans
from app.core import config, rate_limit
from app.core.encryption import hash_email
from app.core.envelope import contact_of
from app.models.access_code import AccessCode
from app.models.billing_notice import CONTRACT_NOTICE, BillingNotice
from app.models.key import Key
from app.services import email_service, pack_service, trial_service
from app.services.beta_service import mailbox

logger = logging.getLogger("veilix.billing")

SIGNATURE_TOLERANCE_SECONDS = 300
ACCESS_STATUSES = ("trialing", "active", "past_due")
ENDING_FORMAT = "%Y-%m-%dT%H:%M"
ENDED_STATUSES = ("canceled", "incomplete_expired")
SEAT_RELEASE_STATUSES = ("canceled", "unpaid", "incomplete_expired")
NEVER_PAID_STATUSES = ("incomplete", "incomplete_expired")
INTERVALS = ("monthly", "yearly")
TESTER_CODES = ("used", "revoked")
PLANS = ("pro", "pack")
FAILED_REFUNDS = ("failed", "canceled")
SUBSCRIPTION_EVENTS = ("customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted")
INVOICE_EVENTS = ("invoice.paid",)
DISPUTE_EVENTS = ("charge.dispute.funds_withdrawn",)
REFUND_EVENTS = ("refund.failed",)
WITHDRAWAL_MARK = "veilix_retractation"
HANDED_TO_SUPPORT = "support"
MAILBOX_MARK = "veilix_boite"
PACK_UNTIL_MARK = "veilix_pack_until"
PACK_PRICE_MARK = "veilix_pack_price"
SUSPENSION_MARK = "veilix_suspension"
TRIAL_REFUSED_MARK = "veilix_essai_refuse"
CARD_READING_DELAY = 10 * 60
TRIAL_NOTICE_WINDOW = 24 * 3600
RELATED_CUSTOMERS_MAX = 20
PAGE_SIZE = 100
SEARCH_PAGES = 10
TIMESTAMP_LENGTH = 12
REMIND_UNTIL = timedelta(days=32)
RECENT_WITHDRAWAL_SECONDS = 24 * 3600
CANCELLATION_NOTICE = "cancellation"
RENEWAL_NOTICE = "renewal"
RESUMED_NOTICE = "resumed"
NO_COPY_YET = ":offert"
CARD_REQUEST_RETRIES = timedelta(days=7)
FINAL_STATUSES = (400, 402, 403, 404)
FINAL_REFUND_REFUSALS = ("charge_disputed", "charge_already_refunded")
LOCK_WAIT_MS = 10000
ALERT_WINDOW_SECONDS = 24 * 3600
UNKNOWN_PRICE_SCOPE = "stripe-unknown-price"
WRONG_MODE_SCOPE = "stripe-wrong-mode"
OFFERS = (("pro-mensuel", "pro", "monthly"), ("pro-annuel", "pro", "yearly"), ("pack", "pack", "yearly"))
YEARLY_OFFERS = tuple(identifier for identifier, _, interval in OFFERS if interval == "yearly")
STRIPE_INTERVALS = {"monthly": "month", "yearly": "year"}
PRICE_CACHE_SECONDS = 600
PRICE_RETRY_SECONDS = 60
PRICE_TIMEOUT_SECONDS = 5
PRICE_WAIT_SECONDS = 3
EXPIRY_WORKERS = 4
PREPARED_SECONDS = 600
CHECKOUT_WAIT_SECONDS = 10
CHECKOUT_QUEUE = 4
SESSION_ID = re.compile(r"^cs_[A-Za-z0-9_]{1,250}$")
SESSION_STATUSES = ("open", "complete", "expired")
LOCALES = ("fr", "en")
REFUND_IN_PROGRESS = ("idempotency_key_in_use", "lock_timeout")
REFUND_IN_PROGRESS_WAITS = (1, 2, 4)
CLOSED = "Le paiement en ligne n'est pas encore ouvert."
BUSY = "Trop de demandes en même temps. Réessayez dans un instant."
UNAVAILABLE = "Paiement indisponible pour le moment. Réessayez plus tard."


class StripeUnreachable(HTTPException):
    def __init__(self):
        super().__init__(status_code=502, detail=UNAVAILABLE)


class StripeRefused(HTTPException):
    def __init__(self, code: str | None, status: int):
        super().__init__(status_code=502, detail=UNAVAILABLE)
        self.code = code
        self.temporary = status not in FINAL_STATUSES
        self.overloaded = status == 429


class CardNotReady(HTTPException):
    def __init__(self):
        super().__init__(status_code=502, detail=UNAVAILABLE)


@dataclass(frozen=True)
class Balance:
    intent: str | None
    remaining: int
    attempts: int


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def configured() -> bool:
    return all((
        config.STRIPE_SECRET_KEY,
        config.STRIPE_WEBHOOK_SECRET,
        config.STRIPE_PRICE_PRO_MONTHLY,
        config.STRIPE_PRICE_PRO_YEARLY,
        config.STRIPE_PRICE_PACK_YEARLY,
        config.STRIPE_PUBLISHABLE_KEY,
    ))


def sales_open() -> bool:
    from app.services.contract_service import seller

    return configured() and (config.APP_ENV != "production" or seller() is not None)


def _prices() -> dict[tuple[str, str], str]:
    return {
        ("pro", "monthly"): config.STRIPE_PRICE_PRO_MONTHLY,
        ("pro", "yearly"): config.STRIPE_PRICE_PRO_YEARLY,
        ("pack", "yearly"): config.STRIPE_PRICE_PACK_YEARLY,
    }


_PRICE_CACHE: dict[str, tuple[float, list[dict]]] = {}
_PRICE_TURN = threading.Lock()


def _price_details(price_id: str, interval: str) -> dict | None:
    price = _request("GET", f"prices/{price_id}", missing_ok=True, timeout=PRICE_TIMEOUT_SECONDS)
    if not isinstance(price, dict) or price.get("active") is False:
        return None
    recurring = price.get("recurring") or {}
    amount = price.get("unit_amount")
    currency = str(price.get("currency") or "").lower()
    if recurring.get("interval") != STRIPE_INTERVALS[interval] or int(recurring.get("interval_count") or 1) != 1:
        return None
    if not isinstance(amount, int) or amount <= 0 or not currency:
        return None
    return {"amount": amount, "currency": currency}


def _since(entry: str) -> float:
    known = _PRICE_CACHE.get(entry)
    return time.monotonic() - known[0] if known else float("inf")


def _offers_settled() -> bool:
    return _since("offers") < PRICE_CACHE_SECONDS or _since("failure") < PRICE_RETRY_SECONDS


def _known_offers() -> list[dict]:
    return _PRICE_CACHE["offers"][1] if "offers" in _PRICE_CACHE else []


def offers() -> list[dict]:
    if not configured():
        return []
    if _offers_settled() or not _PRICE_TURN.acquire(timeout=0 if "offers" in _PRICE_CACHE else PRICE_WAIT_SECONDS):
        return _known_offers()
    try:
        if not _offers_settled():
            _refresh_offers()
    finally:
        _PRICE_TURN.release()
    return _known_offers()


def _refresh_offers() -> None:
    found = []
    try:
        for identifier, plan, interval in OFFERS:
            details = _price_details(_prices()[(plan, interval)], interval)
            if details:
                found.append({"id": identifier, "plan": plan, "interval": interval, **details})
    except HTTPException:
        _PRICE_CACHE["failure"] = (time.monotonic(), [])
        return
    _PRICE_CACHE["offers"] = (time.monotonic(), found)


def _offer_of_price(price_id: str | None) -> tuple[str, str] | None:
    if not price_id:
        return None
    former = config.STRIPE_FORMER_PRICES
    known = {
        ("pro", "monthly"): former["STRIPE_PRICE_PRO_MONTHLY"],
        ("pro", "yearly"): former["STRIPE_PRICE_PRO_YEARLY"],
        ("pack", "yearly"): former["STRIPE_PRICE_PACK_YEARLY"],
    }
    return next((offer for offer, price in _prices().items() if price_id == price or price_id in known[offer]), None)


def plan_of_price(price_id: str | None) -> str | None:
    offer = _offer_of_price(price_id)
    return offer[0] if offer else None


_CLIENT = httpx.Client(
    timeout=httpx.Timeout(20.0, connect=5.0),
    limits=httpx.Limits(max_connections=20, max_keepalive_connections=10, keepalive_expiry=30.0),
)


def _error_code(response: httpx.Response) -> str | None:
    try:
        error = response.json().get("error") or {}
    except (ValueError, AttributeError):
        return None
    return error.get("code") if isinstance(error, dict) else None


def _missing(response: httpx.Response) -> bool:
    return response.status_code == 404 or (response.status_code < 500 and _error_code(response) == "resource_missing")


def _request(method: str, path: str, data: dict | None = None, idempotency: str | None = None, missing_ok: bool = False, timeout: float | None = None) -> dict | None:
    headers = {"Stripe-Version": config.STRIPE_API_VERSION}
    if idempotency:
        headers["Idempotency-Key"] = idempotency
    try:
        response = _CLIENT.request(
            method,
            f"{config.STRIPE_API_URL}/v1/{path}",
            auth=(config.STRIPE_SECRET_KEY, ""),
            data=data,
            headers=headers,
            timeout=timeout or httpx.USE_CLIENT_DEFAULT,
        )
    except httpx.HTTPError as exc:
        logger.error("Stripe injoignable : %s", type(exc).__name__)
        raise StripeUnreachable()
    if missing_ok and _missing(response):
        return None
    if response.status_code >= 400:
        logger.error("Stripe a refusé la requête %s (HTTP %d).", path.split("/")[0], response.status_code)
        raise StripeRefused(_error_code(response), response.status_code)
    return response.json()


def is_beta_tester(db: Session, key: Key) -> bool:
    query = db.query(AccessCode.id).filter(AccessCode.key_id == key.id, AccessCode.phase == "private", AccessCode.status == "used")
    return query.first() is not None


def has_access(key: Key, now: datetime | None = None) -> bool:
    if key.subscription_status != "past_due":
        return key.subscription_status in ACCESS_STATUSES
    now = now or _now()
    grace = timedelta(days=config.PAST_DUE_GRACE_DAYS)
    if key.past_due_since and now >= key.past_due_since + grace:
        return False
    return key.billing_period_end is None or now < key.billing_period_end + grace


def payment_due(now: datetime) -> bool:
    return sales_open() and config.LAUNCH_AT is not None and now >= config.LAUNCH_AT


def _is_admin(key: Key) -> bool:
    return bool(key.is_admin) or key.key_id in plans.ADMIN_KEYS


def _private_tester(db: Session, key: Key) -> bool:
    query = db.query(AccessCode.id).filter(AccessCode.key_id == key.id, AccessCode.phase == "private", AccessCode.status.in_(TESTER_CODES))
    return query.first() is not None


def _free_period(db: Session, key: Key, now: datetime) -> bool:
    return not payment_due(now) and _private_tester(db, key)


def status_after_suspension(db: Session, key: Key, now: datetime | None = None) -> str:
    now = now or _now()
    if _is_admin(key) or has_access(key, now):
        return "active"
    return "active" if _free_period(db, key, now) else "pending_payment"


def _invoice_footer() -> str:
    from app.services.contract_service import seller

    owner = seller()
    if owner is None:
        return config.INVOICE_FOOTER
    return f"{owner.name}, {owner.address}. SIRET {owner.siret}, RCS {owner.rcs}. {config.INVOICE_FOOTER}"


def _customer(db: Session, key: Key) -> str:
    if key.stripe_customer_id:
        return key.stripe_customer_id
    details = {"metadata[veilix_key]": str(key.id), "invoice_settings[footer]": _invoice_footer()}
    account = hashlib.sha256(f"veilix-customer:{key.id}:{key.key_id}".encode()).hexdigest()[:32]
    customer = _request("POST", "customers", details, idempotency=f"veilix-customer-{account}")
    key.stripe_customer_id = customer["id"]
    db.commit()
    return key.stripe_customer_id


def _subscribed_before(db: Session, key: Key) -> bool:
    if not key.stripe_subscription_id:
        return False
    if key.subscription_status not in NEVER_PAID_STATUSES or not key.stripe_customer_id:
        return True
    customer = key.stripe_customer_id
    db.commit()
    return any(item.get("status") not in NEVER_PAID_STATUSES for item in _list("subscriptions", customer=customer, status="all"))


def _ended_before_launch(db: Session, key: Key) -> bool:
    if config.LAUNCH_AT is None or not key.stripe_customer_id:
        return False
    customer, launch = key.stripe_customer_id, int(config.LAUNCH_AT.replace(tzinfo=timezone.utc).timestamp())
    db.commit()
    known = _list("subscriptions", customer=customer, status="all")
    return all(item.get("status") in NEVER_PAID_STATUSES or 0 < int(item.get("ended_at") or 0) < launch for item in known)


def _trial(db: Session, key: Key, plan: str, now: datetime) -> dict:
    tester = config.BETA_TESTER_FREE_DAYS > 0 and is_beta_tester(db, key)
    if _subscribed_before(db, key) and not (tester and _ended_before_launch(db, key)):
        return {}
    if tester:
        start = max(now, config.LAUNCH_AT) if config.LAUNCH_AT else now
        end = start + timedelta(days=config.BETA_TESTER_FREE_DAYS)
        return {"subscription_data[trial_end]": str(int(end.replace(tzinfo=timezone.utc).timestamp()))}
    if config.TRIAL_DAYS > 0 and plan != "pack":
        return {"subscription_data[trial_period_days]": str(config.TRIAL_DAYS)}
    return {}


_PREPARED: dict[int, tuple[float, tuple, str]] = {}


@dataclass
class Turn:
    lock: threading.Lock = field(default_factory=threading.Lock)
    waiting: int = 0


_TURNS: dict[int, Turn] = {}
_TURNS_GUARD = threading.Lock()
WITHDRAWAL_TURN = threading.Lock()


def forget_prepared(key_id: int) -> None:
    _PREPARED.pop(key_id, None)


def _prepared(key_id: int, signature: tuple) -> str | None:
    entry = _PREPARED.get(key_id)
    if entry is None or entry[1] != signature or time.monotonic() - entry[0] >= PREPARED_SECONDS:
        return None
    return entry[2]


def _remember(key_id: int, signature: tuple, secret: str) -> None:
    moment = time.monotonic()
    for known, entry in list(_PREPARED.items()):
        if moment - entry[0] >= PREPARED_SECONDS:
            _PREPARED.pop(known, None)
    _PREPARED[key_id] = (moment, signature, secret)


@contextmanager
def _held(lock: threading.Lock) -> Iterator[None]:
    if not lock.acquire(timeout=CHECKOUT_WAIT_SECONDS):
        raise HTTPException(status_code=502, detail=UNAVAILABLE)
    try:
        yield
    finally:
        lock.release()


@contextmanager
def _turn(key_id: int) -> Iterator[None]:
    with _TURNS_GUARD:
        turn = _TURNS.setdefault(key_id, Turn())
        if turn.waiting >= CHECKOUT_QUEUE:
            raise HTTPException(status_code=429, detail=BUSY)
        turn.waiting += 1
    try:
        with _held(turn.lock):
            yield
    finally:
        with _TURNS_GUARD:
            turn.waiting -= 1
            if not turn.waiting and _TURNS.get(key_id) is turn:
                del _TURNS[key_id]


@contextmanager
def exclusive(db: Session, key: Key) -> Iterator[Key]:
    key_id = key.id
    db.commit()
    with _turn(key_id):
        current = db.get(Key, key_id, populate_existing=True)
        if current is None:
            raise HTTPException(status_code=401, detail="Clé inconnue")
        yield current


def checkout_session(
    db: Session,
    key: Key,
    plan: str,
    interval: str,
    now: datetime | None = None,
    lang: str = "fr",
    renew: bool = False,
    before_creation: Callable[[], None] | None = None,
) -> dict[str, str]:
    with exclusive(db, key) as current:
        return _checkout_session(db, current, plan, interval, now or _now(), lang if lang in LOCALES else "fr", renew, before_creation)


def _checkout_session(db: Session, key: Key, plan: str, interval: str, now: datetime, lang: str, renew: bool, before_creation: Callable[[], None] | None) -> dict[str, str]:
    if not sales_open():
        raise HTTPException(status_code=503, detail=CLOSED)
    if key.status == "suspended":
        raise HTTPException(status_code=403, detail="Clé suspendue")
    if key.subscription_status in ACCESS_STATUSES:
        raise HTTPException(status_code=409, detail="Un abonnement est déjà actif : gérez-le depuis votre tableau de bord.")
    if plan not in PLANS or interval not in INTERVALS:
        raise HTTPException(status_code=400, detail="Offre inconnue.")
    if plan == "pack":
        interval = "yearly"
        if key.founder_number is None and pack_service.availability(db)["remaining"] <= 0:
            raise HTTPException(status_code=409, detail="Le Pack de lancement est épuisé.")
    trial = _trial(db, key, plan, now)
    signature = (plan, interval, lang, tuple(sorted(trial)))
    secret = None if renew else _prepared(key.id, signature)
    if secret:
        return {"client_secret": secret, "publishable_key": config.STRIPE_PUBLISHABLE_KEY}
    if before_creation:
        db.commit()
        before_creation()
    forget_prepared(key.id)
    returning = bool(key.stripe_customer_id)
    customer = _customer(db, key)
    previous = open_sessions(customer) if returning else []
    data = {
        "mode": "subscription",
        "customer": customer,
        "client_reference_id": str(key.id),
        "line_items[0][price]": _prices()[(plan, interval)],
        "line_items[0][quantity]": "1",
        "payment_method_collection": "always",
        "allowed_payment_method_types[0]": "card",
        "subscription_data[metadata][veilix_key]": str(key.id),
        "locale": lang,
        "ui_mode": "elements",
        "return_url": f"{config.FRONTEND_URL}/paiement/retour?session_id={{CHECKOUT_SESSION_ID}}",
        **trial,
    }
    with ThreadPoolExecutor(max_workers=EXPIRY_WORKERS) as pool:
        closures = [pool.submit(_expire, item["id"]) for item in previous]
        session = _request("POST", "checkout/sessions", data)
    for closure in closures:
        closure.result()
    _remember(key.id, signature, session["client_secret"])
    return {"client_secret": session["client_secret"], "publishable_key": config.STRIPE_PUBLISHABLE_KEY}


def session_state(db: Session, key: Key, session_id: str) -> dict:
    if not configured():
        raise HTTPException(status_code=503, detail=CLOSED)
    if not SESSION_ID.match(session_id) or not key.stripe_customer_id:
        raise HTTPException(status_code=404, detail="Session de paiement introuvable.")
    session = _request("GET", f"checkout/sessions/{session_id}", missing_ok=True)
    if not isinstance(session, dict) or session.get("customer") != key.stripe_customer_id:
        raise HTTPException(status_code=404, detail="Session de paiement introuvable.")
    status = session.get("status") if session.get("status") in SESSION_STATUSES else "open"
    if status != "open":
        forget_prepared(key.id)
    access = has_access(key) and key.status != "pending_payment"
    closed = _closing(db, key, session) if status == "complete" and not access else None
    return {"status": status, "access": access, "subscription_status": key.subscription_status, "closed": closed}


def _closing(db: Session, key: Key, session: dict) -> str | None:
    subscription_id = _identifier(session.get("subscription"))
    if key.subscription_status != "canceled" or subscription_id is None or subscription_id != key.stripe_subscription_id:
        return None
    if _noted_offer(db, key, subscription_id) == "pack":
        return "ended"
    found = subscription(subscription_id)
    if found is not None and (found.get("metadata") or {}).get(TRIAL_REFUSED_MARK):
        return "trial_used"
    if found is None or offer_of(found) != "pack" or (found.get("metadata") or {}).get(WITHDRAWAL_MARK) or not _already_refunded(found):
        return "ended"
    return "sold_out"


def _portal(customer: str, **details: str) -> str:
    session = _request("POST", "billing_portal/sessions", {"customer": customer, "return_url": f"{config.FRONTEND_URL}/dashboard", **details})
    return session["url"]


def portal_url(key: Key, cancel: bool = False) -> str:
    if not configured():
        raise HTTPException(status_code=503, detail=CLOSED)
    if not key.stripe_customer_id:
        raise HTTPException(status_code=404, detail="Aucun abonnement à gérer.")
    if cancel and key.stripe_subscription_id and key.subscription_status not in ENDED_STATUSES:
        direct = {"flow_data[type]": "subscription_cancel", "flow_data[subscription_cancel][subscription]": key.stripe_subscription_id}
        try:
            return _portal(key.stripe_customer_id, **direct)
        except StripeRefused:
            logger.warning("Accès direct à la résiliation refusé par Stripe : ouverture de l'espace habituel.")
    return _portal(key.stripe_customer_id)


def _list(path: str, missing_ok: bool = False, **filters: str) -> list[dict]:
    listing = _request("GET", f"{path}?{urlencode({**filters, 'limit': str(PAGE_SIZE)})}", missing_ok=missing_ok) or {}
    return _items(listing)


def _list_pages(path: str, **filters: str) -> list[dict]:
    found: list[dict] = []
    page: dict[str, str] = {}
    for _ in range(SEARCH_PAGES):
        listing = _request("GET", f"{path}?{urlencode({**filters, **page, 'limit': str(PAGE_SIZE)})}") or {}
        items = _items(listing)
        found += items
        if not listing.get("has_more") or not items:
            break
        page = {"starting_after": items[-1]["id"]}
    else:
        logger.error("Liste Stripe interrompue après %d pages.", SEARCH_PAGES)
    return found


def _items(listing: dict) -> list[dict]:
    return [item for item in listing.get("data") or [] if isinstance(item, dict) and item.get("id")]


def _search(path: str, query: str, **filters: str) -> list[dict]:
    found: list[dict] = []
    page: dict[str, str] = {}
    for _ in range(SEARCH_PAGES):
        listing = _request("GET", f"{path}?{urlencode({'query': query, **filters, **page, 'limit': str(PAGE_SIZE)})}") or {}
        found += _items(listing)
        if not listing.get("has_more") or not listing.get("next_page"):
            break
        page = {"page": listing["next_page"]}
    else:
        logger.error("Recherche Stripe interrompue après %d pages.", SEARCH_PAGES)
    return found


def open_sessions(customer: str) -> list[dict]:
    return _list("checkout/sessions", missing_ok=True, customer=customer, status="open")


def _expire(session_id: str) -> None:
    try:
        _request("POST", f"checkout/sessions/{session_id}/expire", missing_ok=True)
    except HTTPException:
        logger.warning("Session de paiement déjà close : expiration inutile.")


def expire_open_sessions(customer: str) -> None:
    for session in open_sessions(customer):
        _expire(session["id"])


def _stop_collection(subscription_id: str) -> None:
    for invoice in _list("invoices", subscription=subscription_id):
        path = f"invoices/{invoice['id']}"
        if invoice.get("status") == "draft":
            invoice = _request("POST", f"{path}/finalize", {"auto_advance": "false"})
        if invoice.get("status") == "open":
            _request("POST", f"{path}/void")


def cancel_at_period_end(subscription_id: str) -> dict:
    return _request("POST", f"subscriptions/{subscription_id}", {"cancel_at_period_end": "true"})


def _cancel(subscription_id: str) -> None:
    path = f"subscriptions/{subscription_id}"
    subscription = _request("GET", path, missing_ok=True)
    if subscription is None:
        logger.warning("Abonnement Stripe introuvable : considéré comme déjà résilié.")
        return
    if subscription.get("status") not in ENDED_STATUSES and _request("DELETE", path, missing_ok=True) is None:
        logger.warning("Abonnement Stripe disparu pendant la résiliation : considéré comme déjà résilié.")
    _stop_collection(subscription_id)


def _identifier(value) -> str | None:
    if isinstance(value, dict):
        value = value.get("id")
    return value if isinstance(value, str) and value else None


def payment_intent_of(invoice: dict) -> str | None:
    intent = _identifier(invoice.get("payment_intent"))
    if intent:
        return intent
    for payment in _list("invoice_payments", invoice=invoice["id"], status="paid"):
        intent = _identifier((payment.get("payment") or {}).get("payment_intent"))
        if intent:
            return intent
    return None


def balance_of(invoice: dict) -> Balance:
    intent = payment_intent_of(invoice)
    refunds = refunds_of(intent) if intent else []
    returned = sum(int(item.get("amount") or 0) for item in refunds if item.get("status") not in FAILED_REFUNDS)
    return Balance(intent=intent, remaining=max(int(invoice.get("amount_paid") or 0) - returned, 0), attempts=len(refunds))


def still_due(invoice: dict, amount: int, balance: Balance) -> int:
    returned = int(invoice.get("amount_paid") or 0) - balance.remaining
    return max(amount - returned, 0)


def _alert_refund(reference: str, amount: int, currency: str | None) -> bool:
    try:
        email_service.send_refund_to_support(reference, amount, currency or "eur")
    except Exception as exc:
        logger.error("Remboursement à vérifier non signalé au support : %s", type(exc).__name__)
        return False
    return True


def _refund_invoice(invoice: dict, amount: int) -> bool:
    invoice_id = invoice["id"]
    balance = balance_of(invoice)
    due = still_due(invoice, amount, balance)
    if not due:
        return True
    done = False
    if balance.intent:
        reference = f"veilix-refund-{invoice_id}" + (f"-{balance.attempts}" if balance.attempts else "")
        try:
            done = refund(balance.intent, due, idempotency=reference)
        except StripeRefused as exc:
            if exc.code not in FINAL_REFUND_REFUSALS:
                if rate_limit.record("refund-refused", invoice_id, ALERT_WINDOW_SECONDS) == 1:
                    _alert_refund(f"facture {invoice_id}", due, invoice.get("currency"))
                raise
            logger.error("Remboursement refusé définitivement par Stripe : %s.", exc.code)
    if not done:
        logger.error("Remboursement non abouti : à terminer à la main.")
        if not _alert_refund(f"facture {invoice_id}", due, invoice.get("currency")):
            raise HTTPException(status_code=502, detail=UNAVAILABLE)
    return done


def _refund_latest_invoice(subscription: dict) -> bool:
    invoice_id = _identifier(subscription.get("latest_invoice"))
    invoice = _request("GET", f"invoices/{invoice_id}", missing_ok=True) if invoice_id else None
    if not invoice or not invoice.get("amount_paid"):
        return False
    dues = [(invoice, int(invoice["amount_paid"]))]
    if _is_upgrade(invoice):
        dues = upgrade_dues(paid_invoices(subscription["id"]), invoice)
    return all([_refund_invoice(item, amount) for item, amount in dues])


def cancel_and_refund(subscription_id: str) -> bool:
    path = f"subscriptions/{subscription_id}"
    subscription = _request("GET", path, missing_ok=True)
    if subscription is None:
        return False
    refunded = _refund_latest_invoice(subscription)
    if subscription.get("status") not in ENDED_STATUSES:
        _request("DELETE", path, missing_ok=True)
    _stop_collection(subscription_id)
    return refunded


def payment_under_way(key: Key) -> bool:
    if not key.stripe_customer_id or not config.STRIPE_SECRET_KEY:
        return False
    if open_sessions(key.stripe_customer_id):
        return True
    listed = _list("subscriptions", missing_ok=True, customer=key.stripe_customer_id, status="all")
    return any(item.get("status") not in ENDED_STATUSES + NEVER_PAID_STATUSES for item in listed)


def _detach_cards(customer: str) -> None:
    kept = []
    for method in _list("payment_methods", missing_ok=True, customer=customer):
        try:
            _request("POST", f"payment_methods/{method['id']}/detach", missing_ok=True)
        except StripeRefused as exc:
            if exc.temporary:
                raise
            kept.append(method["id"])
    if not kept or rate_limit.count("stripe-kept-cards", customer, ALERT_WINDOW_SECONDS):
        return
    try:
        email_service.send_kept_cards_to_support(customer, kept)
    except Exception as exc:
        logger.error("Carte non retirée et non signalée au support : %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail=UNAVAILABLE)
    rate_limit.record("stripe-kept-cards", customer, ALERT_WINDOW_SECONDS)


def erase_customer(key: Key) -> None:
    if not key.stripe_customer_id or not config.STRIPE_SECRET_KEY:
        return
    customer = key.stripe_customer_id
    if any(int(invoice.get("amount_paid") or 0) > 0 for invoice in _list("invoices", missing_ok=True, customer=customer, status="paid")):
        _detach_cards(customer)
        return
    _request("DELETE", f"customers/{customer}", missing_ok=True)


def _quoted(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def customers_by_email(address: str, **filters: str) -> list[dict]:
    found = _search("customers/search", f"email:{_quoted(address)}", **filters)
    return [item for item in found if str(item.get("email") or "").lower() == address.lower()]


def running_subscriptions(address: str) -> list[dict]:
    running = []
    for customer in customers_by_email(address, **{"expand[]": "data.subscriptions"}):
        listed = customer.get("subscriptions") or {}
        running += _list("subscriptions", missing_ok=True, customer=customer["id"], status="all") if listed.get("has_more") else _items(listed)
    return [item for item in running if item.get("status") not in ENDED_STATUSES + NEVER_PAID_STATUSES]


def customer_email(customer: str | None) -> str:
    details = _request("GET", f"customers/{customer}", missing_ok=True) if customer else None
    return str((details or {}).get("email") or "")


def _mailbox_mark(address: str) -> str:
    return hash_email(f"retractation:{mailbox(address)}")


def _customers_by_card(customer: str) -> set[str]:
    charges = _list("charges", customer=customer)
    cards = {((charge.get("payment_method_details") or {}).get("card") or {}).get("fingerprint") for charge in charges} - {None}
    found = {customer}
    for card in cards:
        found.update(_identifier(charge.get("customer")) for charge in _search("charges/search", f"payment_method_details.card.fingerprint:{_quoted(card)}"))
    return found - {None}


def _marked(name: str, value: str, condition: str = "") -> list[dict]:
    found = _search("subscriptions/search", f'metadata["{name}"]:{_quoted(value)}{condition}')
    return [item for item in found if (item.get("metadata") or {}).get(name) == value]


def _box_used(box: str, subscription_id: str) -> bool:
    if _recent_withdrawals(box) > _recent_withdrawals(f"{box}:{subscription_id}"):
        return True
    return any(item["id"] != subscription_id for item in _marked(MAILBOX_MARK, box))


def withdrawn_before(customer: str | None, subscription_id: str) -> bool:
    if not customer:
        return False
    address = customer_email(customer)
    if address and _box_used(_mailbox_mark(address), subscription_id):
        return True
    related = _customers_by_card(customer)
    if len(related) > RELATED_CUSTOMERS_MAX:
        return True
    if address:
        related.update(item["id"] for item in customers_by_email(address)[:RELATED_CUSTOMERS_MAX])
    listed = (item for known in sorted(related) for item in _list("subscriptions", missing_ok=True, customer=known, status="all"))
    return any(item["id"] != subscription_id and (item.get("metadata") or {}).get(WITHDRAWAL_MARK) for item in listed)


def mark_withdrawn(subscription_id: str, customer: str | None, value: str = "1") -> bool:
    try:
        address = customer_email(customer)
    except HTTPException:
        logger.error("Rétractation notée sans l'adresse du client.")
        address = ""
    box = _mailbox_mark(address) if address else None
    first = _note_withdrawal(box, subscription_id) if box else True
    _request("POST", f"subscriptions/{subscription_id}", {f"metadata[{WITHDRAWAL_MARK}]": value, **({f"metadata[{MAILBOX_MARK}]": box} if box else {})})
    return first


def _recent_withdrawals(identifier: str) -> int:
    return rate_limit.count("withdrawn-mailbox", identifier, RECENT_WITHDRAWAL_SECONDS)


def _note_withdrawal(box: str, subscription_id: str) -> bool:
    total, own = (rate_limit.record("withdrawn-mailbox", identifier, RECENT_WITHDRAWAL_SECONDS) for identifier in (box, f"{box}:{subscription_id}"))
    return total <= own


def claim_withdrawal(customer: str | None, subscription_id: str) -> bool:
    with _held(WITHDRAWAL_TURN):
        if withdrawn_before(customer, subscription_id):
            return False
        return mark_withdrawn(subscription_id, customer)


def cancel_subscription(key: Key) -> None:
    subscriptions = [key.stripe_subscription_id] if key.stripe_subscription_id else []
    if key.stripe_customer_id and config.STRIPE_SECRET_KEY:
        listed = _list("subscriptions", missing_ok=True, customer=key.stripe_customer_id, status="all")
        subscriptions += [item["id"] for item in listed if item.get("status") not in ENDED_STATUSES]
    for subscription_id in dict.fromkeys(subscriptions):
        _cancel(subscription_id)


def verify_event(payload: bytes, header: str | None, now: float | None = None) -> dict:
    if not config.STRIPE_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail=CLOSED)
    timestamp = None
    signatures = []
    for item in (header or "").split(","):
        name, _, value = item.strip().partition("=")
        if name == "t":
            timestamp = value
        elif name == "v1":
            signatures.append(value)
    if not timestamp or len(timestamp) > TIMESTAMP_LENGTH or not (timestamp.isascii() and timestamp.isdigit()) or not signatures:
        raise HTTPException(status_code=400, detail="Signature invalide")
    if abs((now if now is not None else time.time()) - int(timestamp)) > SIGNATURE_TOLERANCE_SECONDS:
        raise HTTPException(status_code=400, detail="Signature expirée")
    expected = hmac.new(config.STRIPE_WEBHOOK_SECRET.encode(), timestamp.encode() + b"." + payload, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected.encode(), signature.encode()) for signature in signatures):
        raise HTTPException(status_code=400, detail="Signature invalide")
    try:
        event = json.loads(payload)
    except ValueError:
        raise HTTPException(status_code=400, detail="Requete invalide")
    if not isinstance(event, dict):
        raise HTTPException(status_code=400, detail="Requete invalide")
    return event


def _lock(db: Session, key_id: int) -> Key | None:
    try:
        db.execute(text("SELECT set_config('lock_timeout', :wait, true)"), {"wait": f"{LOCK_WAIT_MS}ms"})
        return db.query(Key).filter(Key.id == key_id).populate_existing().with_for_update().first()
    except OperationalError:
        db.rollback()
        logger.warning("Compte déjà en cours de mise à jour : à reprendre.")
        raise HTTPException(status_code=503, detail=BUSY)


def locked_keys(db: Session, *conditions) -> Iterator[Key]:
    for key_id in [row.id for row in db.query(Key.id).filter(*conditions).order_by(Key.id).all()]:
        db.commit()
        try:
            locked = _lock(db, key_id)
        except HTTPException:
            continue
        if locked is not None and db.query(Key.id).filter(Key.id == key_id, *conditions).first() is not None:
            yield locked
        else:
            db.commit()


def _alert_unlinked(key: Key, customer: str | None) -> None:
    if not customer or rate_limit.record("stripe-unlinked", customer, ALERT_WINDOW_SECONDS) != 1:
        return
    try:
        email_service.send_unlinked_customer_to_support(customer, key.id)
    except Exception as exc:
        logger.error("Client Stripe non rattaché non signalé au support : %s", type(exc).__name__)


def _key_for(db: Session, reference, customer: str | None) -> Key | None:
    key = None
    if str(reference or "").isascii() and str(reference or "").isdigit():
        key = db.get(Key, int(reference))
    if key is None and customer:
        key = db.query(Key).filter(Key.stripe_customer_id == customer).first()
    if key is not None:
        key = _lock(db, key.id)
    if key is None:
        return None
    if key.stripe_customer_id != customer:
        logger.error("Événement Stripe ignoré : client différent de celui de la clé.")
        _alert_unlinked(key, customer)
        return None
    return key


def _orphan(db: Session, reference, customer: str | None) -> bool:
    reference = str(reference or "")
    if not (reference.isascii() and reference.isdigit()) or db.get(Key, int(reference)) is not None:
        return False
    return not (customer and db.query(Key.id).filter(Key.stripe_customer_id == customer).first())


def _period_bound(subscription: dict, name: str) -> datetime | None:
    value = subscription.get(name)
    if not value:
        items = (subscription.get("items") or {}).get("data") or [{}]
        value = items[0].get(name)
    return datetime.fromtimestamp(int(value), timezone.utc).replace(tzinfo=None) if value else None


def _period_end(subscription: dict) -> datetime | None:
    return _period_bound(subscription, "current_period_end")


def _past_due_since(key: Key, subscription: dict, now: datetime) -> datetime | None:
    if key.subscription_status != "past_due":
        return None
    if key.past_due_since:
        return key.past_due_since
    start = _period_bound(subscription, "current_period_start")
    return min(start, now) if start else now


def price_of(subscription: dict) -> dict:
    items = (subscription.get("items") or {}).get("data") or [{}]
    return items[0].get("price") or {}


def _price_of(subscription: dict) -> str | None:
    return price_of(subscription).get("id")


def pack_kept_until(subscription: dict) -> datetime | None:
    mark = str((subscription.get("metadata") or {}).get(PACK_UNTIL_MARK) or "")
    end = _period_end(subscription)
    if not (mark.isascii() and mark.isdigit()) or end is None or plan_of_price(_price_of(subscription)) != "pro":
        return None
    until = datetime.fromtimestamp(int(mark), timezone.utc).replace(tzinfo=None)
    return until if end <= until else None


def _plan_of(key: Key, subscription: dict) -> str | None:
    if key.founder_number is not None and pack_kept_until(subscription):
        return "pack"
    return plan_of_price(_price_of(subscription))


def billed_offer_of(subscription: dict) -> str | None:
    offer = _offer_of_price(_price_of(subscription))
    return next((identifier for identifier, *known in OFFERS if offer == tuple(known)), None)


def offer_of(subscription: dict) -> str | None:
    return "pack" if pack_kept_until(subscription) else billed_offer_of(subscription)


def subscription(subscription_id: str) -> dict | None:
    return _request("GET", f"subscriptions/{subscription_id}", missing_ok=True)


def refunds_of(intent: str) -> list[dict]:
    return _list("refunds", payment_intent=intent)


def _create_refund(intent: str, amount: int, idempotency: str, waits: tuple[int, ...]) -> dict:
    data = {"payment_intent": intent, "amount": str(amount)}
    for wait in waits:
        try:
            return _request("POST", "refunds", data, idempotency=idempotency)
        except StripeRefused as exc:
            if exc.code not in REFUND_IN_PROGRESS:
                raise
        time.sleep(wait)
    return _request("POST", "refunds", data, idempotency=idempotency)


def refund(intent: str, amount: int, idempotency: str, waits: tuple[int, ...] = ()) -> bool:
    created = _create_refund(intent, amount, idempotency, waits)
    return created.get("status") not in FAILED_REFUNDS


def paid_invoices(subscription_id: str) -> list[dict]:
    return [invoice for invoice in _list("invoices", subscription=subscription_id, status="paid") if int(invoice.get("amount_paid") or 0) > 0]


def _invoice_subscription(invoice: dict) -> str | None:
    details = (invoice.get("parent") or {}).get("subscription_details") or {}
    return _identifier(invoice.get("subscription")) or _identifier(details.get("subscription"))


def _charges_pack(invoice: dict) -> bool:
    for line in (invoice.get("lines") or {}).get("data") or []:
        details = (line.get("pricing") or {}).get("price_details") or {}
        price = _identifier(line.get("price")) or _identifier(details.get("price"))
        if plan_of_price(price) == "pack" and int(line.get("amount") or 0) > 0:
            return True
    return False


def _is_upgrade(invoice: dict) -> bool:
    return invoice.get("billing_reason") == "subscription_update" and _charges_pack(invoice)


def issued_at(invoice: dict) -> int:
    return int((invoice.get("status_transitions") or {}).get("paid_at") or invoice.get("created") or 0)


def last_upgrade(invoices: list[dict]) -> dict | None:
    return max((invoice for invoice in invoices if _is_upgrade(invoice)), key=issued_at, default=None)


def _credited(upgrade: dict) -> dict[str | None, int]:
    credits: dict[str | None, int] = {}
    for line in (upgrade.get("lines") or {}).get("data") or []:
        amount = int(line.get("amount") or 0)
        if amount < 0:
            details = ((line.get("parent") or {}).get("subscription_item_details") or {}).get("proration_details") or {}
            origin = _identifier((details.get("credited_items") or {}).get("invoice"))
            credits[origin] = credits.get(origin, 0) - amount
    return credits


def _returned_before(invoice: dict, moment: int) -> int:
    intent = payment_intent_of(invoice)
    refunds = refunds_of(intent) if intent else []
    return sum(int(item.get("amount") or 0) for item in refunds if item.get("status") not in FAILED_REFUNDS and int(item.get("created") or moment) < moment)


def upgrade_dues(invoices: list[dict], upgrade: dict) -> list[tuple[dict, int]]:
    moment = issued_at(upgrade)
    credits = _credited(upgrade)
    dues = [(upgrade, int(upgrade["amount_paid"]))]
    for invoice in sorted((invoice for invoice in invoices if invoice["id"] != upgrade["id"]), key=issued_at, reverse=True):
        paid = int(invoice["amount_paid"])
        origin = invoice["id"] if invoice["id"] in credits else None
        if issued_at(invoice) >= moment:
            dues.append((invoice, paid))
        elif credits.get(origin):
            returned = _returned_before(invoice, moment)
            share = min(credits[origin], paid - returned)
            credits[origin] -= share
            dues.append((invoice, share + returned))
    return dues


def _latest_invoice(subscription: dict) -> dict | None:
    invoice = subscription.get("latest_invoice")
    if isinstance(invoice, str):
        invoice = _request("GET", f"invoices/{invoice}", missing_ok=True)
    return invoice if isinstance(invoice, dict) else None


def _settled(invoice: dict | None) -> bool:
    try:
        return invoice is not None and invoice.get("status") == "paid" and int(invoice.get("amount_paid") or 0) > 0
    except (TypeError, ValueError):
        return False


def _invoice_paid(subscription: dict) -> bool:
    invoice = _latest_invoice(subscription)
    return _settled(invoice) and _charges_pack(invoice)


def _already_refunded(subscription: dict) -> bool:
    invoice = _latest_invoice(subscription)
    intent = payment_intent_of(invoice) if invoice else None
    return bool(intent) and any(item.get("status") not in FAILED_REFUNDS for item in refunds_of(intent))


def _pack_owed(key: Key, subscription: dict) -> bool:
    status = subscription.get("status")
    if key.founder_number is None:
        return status == "active" and _invoice_paid(subscription)
    return key.plan == "pack" or status == "trialing" or _invoice_paid(subscription)


def _apply_pack(db: Session, key: Key, subscription: dict) -> bool:
    if not _pack_owed(key, subscription):
        key.plan = "pro"
        return True
    if key.founder_number is None and _already_refunded(subscription):
        return False
    try:
        pack_service.grant_pack(db, key)
    except pack_service.PackSoldOut:
        return False
    return True


def _refuse_sold_out_pack(db: Session, key: Key, subscription_id: str) -> None:
    logger.error("Pack de lancement payé alors qu'il est épuisé : résiliation et remboursement.")
    refunded = cancel_and_refund(subscription_id)
    key.subscription_status = "canceled"
    if key.plan == "pack":
        key.plan = "pro"
    if key.status == "active":
        key.status = status_after_suspension(db, key)
    db.commit()
    if not key.contact_email:
        return
    try:
        email_service.send_pack_sold_out(contact_of(key), f"{config.FRONTEND_URL}/pricing", refunded=refunded)
    except Exception as exc:
        logger.error("Envoi de l'avis de Pack épuisé impossible : %s", type(exc).__name__)


def _card_fingerprint(subscription: dict) -> str | None:
    chosen = subscription.get("default_payment_method")
    if isinstance(chosen, str):
        chosen = _request("GET", f"payment_methods/{chosen}", missing_ok=True)
    customer = _identifier(subscription.get("customer"))
    methods = [chosen] if chosen else _list("payment_methods", missing_ok=True, customer=customer) if customer else []
    return next((mark for method in methods if (mark := (method.get("card") or {}).get("fingerprint"))), None)


def _trial_allowed(db: Session, key: Key, subscription: dict, now: datetime) -> bool:
    if subscription.get("status") != "trialing" or trial_service.recorded(db, subscription["id"]):
        return True
    fingerprint = _card_fingerprint(subscription)
    first = fingerprint is not None and trial_service.claim(db, fingerprint, subscription["id"], now)
    if first or is_beta_tester(db, key) or _noted_offer(db, key, subscription["id"]) is not None:
        return True
    if fingerprint is None and time.time() - int(subscription.get("created") or 0) < CARD_READING_DELAY:
        logger.warning("Essai commencé sans carte identifiable : décision remise à plus tard.")
        raise CardNotReady()
    return False


def _refuse_used_trial(db: Session, key: Key, subscription_id: str, now: datetime) -> None:
    logger.info("Essai refusé : la carte a déjà servi à un essai ou n'est pas identifiable.")
    _request("POST", f"subscriptions/{subscription_id}", {f"metadata[{TRIAL_REFUSED_MARK}]": "1"})
    _cancel(subscription_id)
    key.subscription_status = "canceled"
    _close_access(db, key, "canceled", now)
    db.commit()
    contact = contact_of(key)
    if not contact or not rate_limit.allow("trial-refused", contact.strip().lower(), 1, TRIAL_NOTICE_WINDOW):
        return
    try:
        email_service.send_trial_already_used(contact, f"{config.FRONTEND_URL}/pricing")
    except Exception as exc:
        logger.error("Envoi de l'avis d'essai déjà utilisé impossible : %s", type(exc).__name__)


def ends_at(subscription: dict) -> datetime | None:
    chosen = subscription.get("cancel_at")
    if chosen:
        return datetime.fromtimestamp(int(chosen), timezone.utc).replace(tzinfo=None)
    return _period_end(subscription) if subscription.get("cancel_at_period_end") else None


def contract_reference(key: Key, subscription: dict) -> str:
    offer = offer_of(subscription)
    waiting = NO_COPY_YET if offer == "pack" and key.plan != "pack" else ""
    return f"{subscription['id']}:{offer}{waiting}"


def cancellation_reference(subscription: dict) -> str | None:
    ending = ends_at(subscription)
    return f"{subscription['id']}:{ending:{ENDING_FORMAT}}" if ending else None


def _note_contract(db: Session, key: Key, subscription: dict) -> None:
    offer = offer_of(subscription)
    if offer is None or (offer.partition("-")[0] != key.plan and subscription.get("status") != "trialing"):
        return
    known = db.query(BillingNotice).filter_by(key_id=key.id, kind=CONTRACT_NOTICE).order_by(BillingNotice.id.desc()).first()
    reference = contract_reference(key, subscription)
    if known is None or known.reference != reference:
        db.add(BillingNotice(key_id=key.id, kind=CONTRACT_NOTICE, reference=reference, created_at=_now()))


def _noted_offer(db: Session, key: Key, subscription_id: str) -> str | None:
    known = BillingNotice.reference.startswith(f"{subscription_id}:", autoescape=True)
    noted = db.query(BillingNotice.reference).filter(BillingNotice.key_id == key.id, BillingNotice.kind == CONTRACT_NOTICE, known).order_by(BillingNotice.id.desc()).first()
    return noted[0].partition(":")[2] if noted else None


def note_resumed(db: Session, key_id: int, subscription_id: str) -> None:
    db.query(BillingNotice).filter_by(key_id=key_id, kind=RESUMED_NOTICE).delete(synchronize_session=False)
    db.add(BillingNotice(key_id=key_id, kind=RESUMED_NOTICE, reference=subscription_id, created_at=_now(), sent_at=_now()))


def settle_resumed(db: Session, subscription_id: str) -> None:
    for key in locked_keys(db, Key.stripe_subscription_id == subscription_id):
        pending = db.query(BillingNotice).filter(BillingNotice.key_id == key.id, BillingNotice.kind == CANCELLATION_NOTICE, BillingNotice.reference.startswith(f"{subscription_id}:", autoescape=True))
        current = subscription(subscription_id) if pending.first() else None
        if current and current.get("status") not in ENDED_STATUSES and not ends_at(current):
            pending.delete(synchronize_session=False)
            note_resumed(db, key.id, subscription_id)
            remind_resumed(db, key.id, current)
        db.commit()


def changed_since(db: Session, subscription_id: str, moment: datetime) -> bool:
    known = or_(
        and_(BillingNotice.kind == RESUMED_NOTICE, BillingNotice.reference == subscription_id),
        and_(BillingNotice.kind == CANCELLATION_NOTICE, BillingNotice.reference.startswith(f"{subscription_id}:", autoescape=True)),
    )
    return db.query(BillingNotice.id).filter(known, BillingNotice.created_at > moment).first() is not None


def renewal_reference(subscription_id: str, period_end: datetime) -> str:
    return f"{subscription_id}:{period_end:%Y-%m-%d}"


def reminded(db: Session, key_id: int, kind: str, reference: str) -> bool:
    known = BillingNotice.reference.startswith(reference, autoescape=True)
    return db.query(BillingNotice.id).filter(BillingNotice.key_id == key_id, BillingNotice.kind == kind, known).first() is not None


def remind_resumed(db: Session, key_id: int, subscription: dict) -> None:
    end = _period_end(subscription)
    if billed_offer_of(subscription) not in YEARLY_OFFERS or subscription.get("status") != "active" or ends_at(subscription) or end is None or end > _now() + REMIND_UNTIL:
        return
    reference = renewal_reference(subscription["id"], end)
    if not reminded(db, key_id, RENEWAL_NOTICE, reference):
        db.add(BillingNotice(key_id=key_id, kind=RENEWAL_NOTICE, reference=reference, created_at=_now()))


def _note_cancellation(db: Session, key: Key, subscription: dict) -> None:
    cancellations = db.query(BillingNotice).filter_by(key_id=key.id, kind=CANCELLATION_NOTICE)
    reference = cancellation_reference(subscription)
    if reference is None:
        if cancellations.delete(synchronize_session=False):
            note_resumed(db, key.id, subscription["id"])
            remind_resumed(db, key.id, subscription)
    elif cancellations.filter_by(reference=reference).first() is None:
        db.add(BillingNotice(key_id=key.id, kind=CANCELLATION_NOTICE, reference=reference, created_at=_now()))


def _forget_outdated_reminder(db: Session, key: Key, subscription: dict) -> None:
    billed = billed_offer_of(subscription)
    for reminder in db.query(BillingNotice).filter(BillingNotice.key_id == key.id, BillingNotice.kind == RENEWAL_NOTICE, BillingNotice.sent_at.isnot(None)):
        if reminder.reference.rpartition(":")[2] != billed:
            db.delete(reminder)
    db.flush()


def _warn_support(scope: str, reference: str, send: Callable[[], None]) -> None:
    if rate_limit.count(scope, reference, ALERT_WINDOW_SECONDS):
        return
    try:
        send()
    except Exception as exc:
        logger.error("Alerte Stripe non envoyée au support : %s", type(exc).__name__)
        return
    rate_limit.record(scope, reference, ALERT_WINDOW_SECONDS)


def _alert_unknown_price(key: Key, subscription: dict) -> None:
    logger.error("Abonnement Stripe à un prix inconnu : compte %d, dernière offre connue gardée.", key.id)
    reference = str(subscription.get("id") or key.id)
    _warn_support(UNKNOWN_PRICE_SCOPE, reference, lambda: email_service.send_unknown_price_to_support(reference, _price_of(subscription), key.id))


def _resume_noted(db: Session, key: Key, subscription: dict) -> bool:
    noted = _noted_offer(db, key, key.stripe_subscription_id) if key.status == "pending_payment" else None
    if noted is None:
        return True
    if noted == "pack":
        if not _settled(_latest_invoice(subscription)) or _already_refunded(subscription):
            return True
        try:
            pack_service.grant_pack(db, key)
        except pack_service.PackSoldOut:
            return False
    key.status = "active"
    return True


def _close_access(db: Session, key: Key, status: str, now: datetime) -> None:
    if _free_period(db, key, now):
        if key.founder_number is not None:
            key.plan = "pack"
    elif status in SEAT_RELEASE_STATUSES:
        pack_service.release(db, key)
    if key.status == "active":
        key.status = status_after_suspension(db, key, now)


def apply_subscription(db: Session, key: Key, subscription: dict) -> None:
    status = str(subscription.get("status") or "")
    key.stripe_subscription_id = subscription.get("id") or key.stripe_subscription_id
    key.stripe_customer_id = key.stripe_customer_id or subscription.get("customer")
    key.subscription_status = status
    key.billing_period_end = _period_end(subscription)
    now = _now()
    key.past_due_since = _past_due_since(key, subscription, now)
    access = has_access(key, now)
    plan = _plan_of(key, subscription) if access else None
    if plan is not None and not _trial_allowed(db, key, subscription, now):
        _refuse_used_trial(db, key, key.stripe_subscription_id, now)
        return
    if plan is not None:
        if plan == "pack" and not _apply_pack(db, key, subscription):
            _refuse_sold_out_pack(db, key, key.stripe_subscription_id)
            return
        if plan == "pro":
            key.plan = "pro"
        if key.status == "pending_payment":
            key.status = "active"
        _note_contract(db, key, subscription)
        _forget_outdated_reminder(db, key, subscription)
        _note_cancellation(db, key, subscription)
    else:
        if access:
            _alert_unknown_price(key, subscription)
            if not _resume_noted(db, key, subscription):
                _refuse_sold_out_pack(db, key, key.stripe_subscription_id)
                return
        else:
            _close_access(db, key, status, now)
        planned_end = status == "canceled" and ends_at(subscription) is not None
        if planned_end or status not in (*ENDED_STATUSES, *NEVER_PAID_STATUSES):
            _note_cancellation(db, key, subscription)
    db.commit()


def align_collection(key: Key, subscription: dict) -> bool:
    paused = bool((subscription.get("metadata") or {}).get(SUSPENSION_MARK))
    suspended = key.status == "suspended"
    if paused == suspended or subscription.get("status") in ENDED_STATUSES + NEVER_PAID_STATUSES:
        return False
    if suspended:
        _stop_collection(subscription["id"])
    change = {"pause_collection[behavior]": "void"} if suspended else {"pause_collection": ""}
    _request("POST", f"subscriptions/{subscription['id']}", {**change, f"metadata[{SUSPENSION_MARK}]": "1" if suspended else ""})
    return True


def resume_collection(key: Key) -> bool:
    found = subscription(key.stripe_subscription_id) if key.stripe_subscription_id and configured() else None
    if found is None:
        return False
    changed = align_collection(key, found)
    rate_limit.forget("billing-paused", str(key.id))
    return changed


def paused_subscriptions() -> list[str]:
    return [item["id"] for item in _marked(SUSPENSION_MARK, "1", ' AND -status:"canceled"')]


def _refresh_subscription(db: Session, key: Key, subscription_id: str) -> str:
    key = _lock(db, key.id)
    if key is None:
        return "ignored"
    found = _request("GET", f"subscriptions/{subscription_id}")
    if key.stripe_subscription_id not in (None, subscription_id) and found.get("status") in ENDED_STATUSES:
        return "ignored"
    apply_subscription(db, key, found)
    try:
        align_collection(key, found)
    except HTTPException:
        logger.error("Prélèvements non alignés sur l'état du compte %d : à reprendre.", key.id)
    return "updated"


def paid_subscriptions(intent: str) -> Iterator[tuple[dict, dict]]:
    for payment in _list("invoice_payments", **{"payment[type]": "payment_intent", "payment[payment_intent]": intent}):
        invoice_id = _identifier(payment.get("invoice"))
        invoice = _request("GET", f"invoices/{invoice_id}", missing_ok=True) if invoice_id else None
        subscription_id = _invoice_subscription(invoice or {})
        found = subscription(subscription_id) if subscription_id else None
        if found is not None:
            yield invoice, found


def _end_disputed(db: Session, dispute: dict) -> str:
    intent = _identifier(dispute.get("payment_intent"))
    if intent is None:
        return "ignored"
    result = "ignored"
    for _, found in paid_subscriptions(intent):
        subscription_id = found["id"]
        logger.warning("Paiement repris par la banque : abonnement résilié.")
        key = _key_for(db, (found.get("metadata") or {}).get("veilix_key"), _identifier(found.get("customer")))
        _cancel(subscription_id)
        if key is not None and key.stripe_subscription_id == subscription_id:
            _refresh_subscription(db, key, subscription_id)
        result = "canceled"
    return result


def live_mode() -> bool:
    return "_live_" in config.STRIPE_SECRET_KEY[:len("sk_live_")]


def handle_event(db: Session, event: dict) -> str:
    kind = event.get("type")
    if bool(event.get("livemode")) != live_mode():
        logger.error("Événement Stripe ignoré : il ne vient pas du mode attendu.")
        _warn_support(WRONG_MODE_SCOPE, "all", lambda: email_service.send_wrong_mode_to_support(str(kind), live_mode()))
        return "ignored"
    payload = (event.get("data") or {}).get("object") or {}
    if kind == "checkout.session.completed":
        key = _key_for(db, payload.get("client_reference_id"), payload.get("customer"))
        if key is None and payload.get("subscription") and _orphan(db, payload.get("client_reference_id"), payload.get("customer")):
            logger.error("Paiement reçu pour un compte supprimé : abonnement résilié et remboursé.")
            cancel_and_refund(payload["subscription"])
            return "canceled"
        if key is None or not payload.get("subscription"):
            return "ignored"
        if key.stripe_subscription_id and key.stripe_subscription_id != payload["subscription"] and has_access(key):
            second = subscription(payload["subscription"])
            if second is None or second.get("status") in ENDED_STATUSES:
                return "ignored"
            logger.error("Second abonnement pour le même compte : résilié et remboursé.")
            cancel_and_refund(payload["subscription"])
            return "canceled"
        forget_prepared(key.id)
        return _refresh_subscription(db, key, payload["subscription"])
    if kind in SUBSCRIPTION_EVENTS:
        key = _key_for(db, (payload.get("metadata") or {}).get("veilix_key"), payload.get("customer"))
        if key is None or not payload.get("id"):
            return "ignored"
        if key.stripe_subscription_id and key.stripe_subscription_id != payload["id"] and has_access(key):
            return "ignored"
        return _refresh_subscription(db, key, payload["id"])
    if kind in INVOICE_EVENTS:
        subscription_id = _invoice_subscription(payload)
        key = _key_for(db, None, payload.get("customer")) if subscription_id else None
        if key is None:
            return "ignored"
        if key.stripe_subscription_id and key.stripe_subscription_id != subscription_id:
            return "ignored"
        return _refresh_subscription(db, key, subscription_id)
    if kind in DISPUTE_EVENTS:
        return _end_disputed(db, payload)
    if kind in REFUND_EVENTS:
        if not _alert_refund(f"remboursement {payload.get('id')}", int(payload.get("amount") or 0), payload.get("currency")):
            raise HTTPException(status_code=502, detail=UNAVAILABLE)
        return "alerted"
    return "ignored"


def require_payment_after_launch(db: Session, now: datetime) -> int:
    if not payment_due(now):
        return 0
    from app.services.beta_service import _with_contact

    testers = (
        db.query(Key)
        .join(AccessCode, AccessCode.key_id == Key.id)
        .filter(AccessCode.phase == "private", AccessCode.status.in_(TESTER_CODES), Key.payment_requested_at.is_(None))
        .filter(or_(Key.status == "active", and_(Key.status == "pending_payment", Key.stripe_subscription_id.is_(None))))
        .filter(Key.is_admin.is_(False), Key.key_id.notin_(plans.ADMIN_KEYS))
        .all()
    )
    switched = 0
    for key, address in _with_contact(db, testers):
        if has_access(key, now):
            continue
        switched += key.status == "active"
        key.status = "pending_payment"
        db.commit()
        try:
            if address:
                email_service.send_payment_required(address, f"{config.FRONTEND_URL}/pricing?paiement=requis", config.BETA_TESTER_FREE_DAYS)
        except Exception as exc:
            logger.error("Envoi de la demande de moyen de paiement impossible : %s", type(exc).__name__)
            if now < config.LAUNCH_AT + CARD_REQUEST_RETRIES:
                continue
        key.payment_requested_at = now
        db.commit()
    return switched


def release_unpaid_pack_seats(db: Session, now: datetime) -> int:
    limit = now - timedelta(days=config.PACK_SEAT_HOLD_DAYS)
    released = 0
    for key in locked_keys(db, Key.founder_number.isnot(None), Key.status == "pending_payment", Key.payment_requested_at <= limit):
        if not has_access(key, now):
            pack_service.release(db, key)
            released += 1
        db.commit()
    return released


def expire_past_due(db: Session, now: datetime) -> int:
    expired = 0
    for key in locked_keys(db, Key.subscription_status == "past_due", Key.status == "active"):
        key.past_due_since = key.past_due_since or now
        if not has_access(key, now):
            key.status = "pending_payment"
            expired += 1
        db.commit()
    return expired
