import json
import logging
from datetime import datetime, timedelta, timezone
from functools import cache
from pathlib import Path

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import plans
from app.core import config, rate_limit
from app.core.envelope import contact_of
from app.models.access_code import AccessCode
from app.models.alias import Alias
from app.models.billing_notice import BillingNotice
from app.models.key import Key
from app.services import billing_service, digest_service, email_service, withdrawal_service
from app.services.beta_service import mailbox, readable
from app.services.email_service import ContractDetails, Seller

logger = logging.getLogger("veilix.billing")

CONDITIONS = Path(__file__).resolve().parents[1] / "documents" / "conditions.json"
CONTRACT = billing_service.CONTRACT_NOTICE
CANCELLATION = billing_service.CANCELLATION_NOTICE
RENEWAL = billing_service.RENEWAL_NOTICE
TRIAL_END = "trial_end"
FIRST_ALIAS = "first_alias"
SENT, OUTDATED, WAITING, LIMITED = "sent", "outdated", "waiting", "limited"
NO_PRICE = (0, "eur", False)
MONTHLY_OFFER = "pro-mensuel"
FIRST_RETRY = timedelta(minutes=5)
LONGEST_RETRY = timedelta(days=1)
MAX_ATTEMPTS = 60
MAX_CONSECUTIVE_FAILURES = 3
DAILY_NOTICES = 3
URGENT_FACTOR = 2
MAILBOX_NOTICES = 10
MAILBOX_LIMITS = {CONTRACT: 50, CANCELLATION: 50}
DAY_SECONDS = 24 * 3600
LIMITED_RETRY = timedelta(hours=1)
LAST_DELAY = timedelta(days=1)
ENDED_EARLY = timedelta(hours=1)
REMIND_FROM = timedelta(days=75)
REMIND_UNTIL = billing_service.REMIND_UNTIL
LEGAL_LIMIT = timedelta(days=31)
TRIAL_END_FROM = timedelta(days=7)
TRIAL_END_UNTIL = timedelta(days=1)
FIRST_ALIAS_FROM = timedelta(days=13)
FIRST_ALIAS_UNTIL = timedelta(days=10)
PARTS = ("cgv", "cgu")
LANGUAGES = ("fr", "en")


@cache
def _conditions() -> dict:
    return json.loads(CONDITIONS.read_text(encoding="utf-8"))


def seller() -> Seller | None:
    siret = "".join(config.LEGAL_SIRET.split())
    if not all((config.LEGAL_NAME, config.LEGAL_ADDRESS, config.LEGAL_PHONE, config.LEGAL_RCS_CITY)) or len(siret) != 14 or not siret.isdigit():
        return None
    siren = f"{siret[:3]} {siret[3:6]} {siret[6:9]}"
    return Seller(f"{config.LEGAL_NAME} EI", config.LEGAL_ADDRESS, config.LEGAL_PHONE, f"{siren} {siret[9:]}", f"{config.LEGAL_RCS_CITY} {siren}")


def _article(section: dict, terms: dict, mediator: dict, owner: Seller | None) -> str:
    named = f"{owner.name}, {owner.address}, {owner.phone}," if owner else terms["seller"]
    recipient = f"{owner.name}, {owner.address}" if owner else terms["recipient"]
    if section.get("mediator"):
        body = "\n".join((terms["mediation"], mediator["name"], mediator["street"], mediator["city"], mediator["phone"], mediator["site"], mediator["email"]))
    else:
        box = (paragraph.replace("{recipient}", recipient) for paragraph in section.get("box", ()))
        body = "\n\n".join((section["content"].replace("{editor}", named), *box))
    return f"{section['title']}\n\n{body}"


def terms_text() -> str:
    conditions, owner = _conditions(), seller()
    documents = []
    for language in LANGUAGES:
        terms = conditions[language]
        for part in PARTS:
            articles = "\n\n".join(_article(section, terms, conditions["mediator"], owner) for section in terms["sections"][part])
            documents.append(f"{terms['titles'][part].upper()}\nVeilix, {terms['updated']}\n\n{articles}")
    return "\n\n\n".join(documents) + "\n"


def _recipient(db: Session, key: Key) -> str | None:
    address = readable(db, key.id, lambda: contact_of(key)) if key.contact_email else None
    if address or not key.stripe_customer_id:
        return address
    customer = billing_service._request("GET", f"customers/{key.stripe_customer_id}", missing_ok=True) or {}
    return customer.get("email") or None


def _price(subscription: dict, offer: str) -> tuple[int, str, bool] | None:
    price = billing_service.price_of(subscription)
    if offer == billing_service.billed_offer_of(subscription) and price.get("unit_amount") is not None:
        return int(price["unit_amount"]), price.get("currency") or "eur", offer == MONTHLY_OFFER
    known = next((item for item in billing_service.offers() if item["id"] == offer), None)
    return (known["amount"], known["currency"], offer == MONTHLY_OFFER) if known else None


def _details(key: Key, kind: str, subscription: dict, now: datetime) -> ContractDetails | None:
    contract = withdrawal_service.contract_of(subscription["id"], now)
    current = billing_service.offer_of(subscription)
    offer = billing_service.billed_offer_of(subscription) if kind in (RENEWAL, TRIAL_END) else current
    price = NO_PRICE if kind == CANCELLATION else _price(subscription, offer) if offer else None
    if contract is None or offer is None or price is None:
        logger.error("Avis de contrat sans prix lisible, compte %d.", key.id)
        return None
    plan = "pro" if offer != "pack" or key.plan != "pack" else "pack"
    amount, currency, monthly = price
    return ContractDetails(
        offer=offer,
        amount=amount,
        currency=currency,
        monthly=monthly,
        aliases=plans.alias_quota(plan),
        inboxes=plans.destination_limit(plan),
        seat=key.founder_number if plan == "pack" else None,
        subscribed_on=contract.upgraded_on if offer == "pack" and contract.upgraded_on else contract.subscribed_on,
        withdraw_until=contract.last_day if withdrawal_service.paris(now).date() <= contract.last_day else None,
        trial=subscription.get("status") == "trialing",
        late=subscription.get("status") in ("past_due", "unpaid"),
        suspended=key.status == "pending_payment",
        frozen=key.status == "suspended",
        switching=offer != current,
        ends=billing_service.ends_at(subscription),
        period_end=billing_service._period_end(subscription),
        reference=subscription["id"],
    )


def _has_alias(db: Session, key: Key) -> bool:
    return db.query(Alias.id).filter(Alias.key_id == key.id).first() is not None


def _current(db: Session, notice: BillingNotice, key: Key, subscription: dict) -> bool:
    status = subscription.get("status")
    if notice.kind == CANCELLATION and status in billing_service.ENDED_STATUSES:
        planned, ended = _ending(notice), subscription.get("ended_at")
        return ended is None or datetime.fromtimestamp(int(ended), timezone.utc).replace(tzinfo=None) >= planned - ENDED_EARLY
    if notice.kind == CANCELLATION:
        return notice.reference == billing_service.cancellation_reference(subscription)
    if status not in billing_service.ACCESS_STATUSES:
        return False
    if notice.kind == CONTRACT:
        return notice.reference == billing_service.contract_reference(key, subscription)
    end = billing_service._period_end(subscription)
    if notice.kind != RENEWAL and (status != "trialing" or key.status != "active"):
        return False
    if notice.kind == FIRST_ALIAS and _has_alias(db, key):
        return False
    return end is not None and billing_service.ends_at(subscription) is None and notice.reference == billing_service.renewal_reference(subscription["id"], end)


def _ending(notice: BillingNotice) -> datetime:
    return datetime.strptime(notice.reference.partition(":")[2], billing_service.ENDING_FORMAT)


def _over(scope: str, identifier: str, limit: int, urgent: bool) -> bool:
    return rate_limit.count(scope, identifier, DAY_SECONDS) >= limit * (URGENT_FACTOR if urgent else 1)


def _mailbox_limit(kind: str) -> int:
    return MAILBOX_LIMITS.get(kind, MAILBOX_NOTICES)


def _send(db: Session, notice: BillingNotice, key: Key, now: datetime) -> str:
    subscription = billing_service.subscription(notice.reference.partition(":")[0])
    if subscription is None:
        return OUTDATED
    if not _current(db, notice, key, subscription):
        if notice.kind == CANCELLATION:
            billing_service.remind_resumed(db, key.id, subscription)
        return OUTDATED
    details = _details(key, notice.kind, subscription, now)
    if details is None:
        return WAITING
    urgent = notice.kind == RENEWAL and details.period_end - now < REMIND_UNTIL + LAST_DELAY
    if _over("contract-notice", str(key.id), DAILY_NOTICES, urgent):
        return LIMITED
    address = _recipient(db, key)
    if address is None:
        logger.error("Avis de contrat sans adresse lisible, compte %d.", key.id)
        return WAITING
    box = f"{notice.kind}:{mailbox(address)}"
    if _over("contract-mailbox", box, _mailbox_limit(notice.kind), urgent):
        return LIMITED
    if notice.kind == CONTRACT:
        email_service.send_contract(address, details, seller(), _conditions()["mediator"], terms_text())
    elif notice.kind == CANCELLATION:
        ending = _ending(notice)
        email_service.send_cancellation(address, details, ending, over=ending <= now)
    elif notice.kind == TRIAL_END:
        email_service.send_trial_ending(address, details, *digest_service.totals(db, key))
    elif notice.kind == FIRST_ALIAS:
        email_service.send_first_alias(address)
    else:
        if details.period_end - now < LEGAL_LIMIT:
            logger.error("Rappel de renouvellement parti à moins d'un mois de l'échéance, compte %d.", key.id)
        email_service.send_renewal_notice(address, details)
        notice.reference = f"{notice.reference}:{details.offer}"
    rate_limit.record("contract-mailbox", box, DAY_SECONDS)
    return SENT


def closing_message(db: Session, key: Key, now: datetime):
    if not billing_service.configured() or not key.stripe_subscription_id or key.subscription_status in (None, *billing_service.ENDED_STATUSES, *billing_service.NEVER_PAID_STATUSES):
        return None
    try:
        subscription = billing_service.subscription(key.stripe_subscription_id)
        details = _details(key, CANCELLATION, subscription, now) if subscription else None
        address = _recipient(db, key)
    except Exception as exc:
        db.rollback()
        logger.error("Préparation de la confirmation de fin de contrat impossible : %s", type(exc).__name__)
        return None
    if details is None or address is None:
        return None

    def send() -> None:
        try:
            email_service.send_cancellation(address, details, now, over=True, erased=True)
        except Exception as exc:
            logger.error("Envoi de la confirmation de fin de contrat impossible : %s", type(exc).__name__)

    return send


def _attempt(db: Session, notice: BillingNotice, key: Key, now: datetime) -> str:
    try:
        return _send(db, notice, key, now)
    except Exception as exc:
        db.rollback()
        logger.error("Envoi d'un avis de contrat impossible, à reprendre : %s", type(exc).__name__)
        return WAITING


def send_notices(db: Session, now: datetime | None = None) -> int:
    if not billing_service.configured():
        return 0
    now = now or datetime.now(timezone.utc).replace(tzinfo=None)
    due = or_(BillingNotice.retry_at.is_(None), BillingNotice.retry_at <= now)
    waiting = db.query(BillingNotice.id).filter(BillingNotice.sent_at.is_(None), BillingNotice.attempts < MAX_ATTEMPTS, due).order_by(BillingNotice.id).all()
    sent = failures = 0
    for (notice_id,) in waiting:
        notice = db.get(BillingNotice, notice_id, populate_existing=True)
        key = db.get(Key, notice.key_id) if notice else None
        if key is None:
            continue
        kind, account, attempts, subscription_id = notice.kind, key.id, notice.attempts, notice.reference.partition(":")[0]
        outcome = _attempt(db, notice, key, now)
        row = db.query(BillingNotice).filter(BillingNotice.id == notice_id)
        if outcome == OUTDATED:
            if row.delete(synchronize_session=False) and kind == CANCELLATION:
                billing_service.note_resumed(db, account, subscription_id)
        elif outcome == SENT:
            row.update({"sent_at": now}, synchronize_session=False)
            rate_limit.record("contract-notice", str(account), DAY_SECONDS)
        elif outcome == LIMITED:
            row.update({"retry_at": now + LIMITED_RETRY}, synchronize_session=False)
        else:
            row.update({"attempts": attempts + 1, "retry_at": now + min(FIRST_RETRY * 2 ** min(attempts, 10), LONGEST_RETRY)}, synchronize_session=False)
            if attempts + 1 >= MAX_ATTEMPTS:
                logger.error("Avis de contrat (%s) abandonné après %d essais, compte %d : à envoyer à la main.", kind, MAX_ATTEMPTS, account)
        db.commit()
        sent += outcome == SENT
        failures = failures + 1 if outcome == WAITING else 0
        if failures >= MAX_CONSECUTIVE_FAILURES:
            logger.error("Envoi des avis de contrat interrompu après %d échecs de suite.", failures)
            break
    return sent


def _note(db: Session, kind: str, now: datetime, *window) -> int:
    noted = 0
    cancelled = db.query(BillingNotice.id).filter(BillingNotice.key_id == Key.id, BillingNotice.kind == CANCELLATION).exists()
    for key in billing_service.locked_keys(db, *window, ~cancelled):
        reference = billing_service.renewal_reference(key.stripe_subscription_id, key.billing_period_end)
        if not billing_service.reminded(db, key.id, kind, reference):
            db.add(BillingNotice(key_id=key.id, kind=kind, reference=reference, created_at=now))
            noted += 1
        db.commit()
    return noted


def note_renewals(db: Session, now: datetime) -> int:
    if not billing_service.configured():
        return 0
    return _note(db, RENEWAL, now, Key.subscription_status == "active", Key.billing_period_end > now + REMIND_UNTIL, Key.billing_period_end <= now + REMIND_FROM)


def note_trials(db: Session, now: datetime) -> int:
    if not billing_service.configured():
        return 0
    trial = (Key.subscription_status == "trialing", Key.status == "active")
    without_alias = ~db.query(Alias.id).filter(Alias.key_id == Key.id).exists()
    public = ~db.query(AccessCode.id).filter(AccessCode.key_id == Key.id, AccessCode.phase == "private", AccessCode.status == "used").exists()
    return _note(
        db, FIRST_ALIAS, now, *trial, without_alias, public, Key.billing_period_end > now + FIRST_ALIAS_UNTIL, Key.billing_period_end <= now + FIRST_ALIAS_FROM,
    ) + _note(
        db, TRIAL_END, now, *trial, Key.billing_period_end > now + TRIAL_END_UNTIL, Key.billing_period_end <= now + TRIAL_END_FROM,
    )
