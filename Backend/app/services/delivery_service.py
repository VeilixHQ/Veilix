import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import text, update
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.encryption import hash_email
from app.db.session import SideSession
from app.models.alias import Alias
from app.models.delivery import DestinationHealth
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.models.reply_complaint import ReplyComplaint
from app.models.reply_route import ReplyRoute
from app.services import email_service, leak_service, reply_service
from app.services.inbound_service import destination_of, normalize_address

logger = logging.getLogger("veilix.delivery")

HARD_BOUNCE_REASONS = ("bounce", "suppress-bounce")
CONTENT_REASON = "content"
UNCOUNTED_REASONS = (CONTENT_REASON, "other")
SOFT_FAILURE_THRESHOLD = 5
SOFT_FAILURE_WINDOW = timedelta(hours=72)
COMPLAINT_THRESHOLD = 3
COMPLAINT_WINDOW = timedelta(days=30)
REPLY_COMPLAINT_THRESHOLD = 5
NOTICES_PER_DAY = 5
UNREADABLE_NOTICES_PER_DAY = 1
UNREADABLE_SCOPE = "unreadable-notice"
FORWARD_FAILURE_SCOPE = "forward-failure-notice"
DAY_SECONDS = 24 * 3600

_ENSURE_HEALTH = text("INSERT INTO destination_health (email_hmac) VALUES (:email_hmac) ON CONFLICT (email_hmac) DO NOTHING")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _health(db: Session, email_hmac: str) -> DestinationHealth:
    db.execute(_ENSURE_HEALTH, {"email_hmac": email_hmac})
    return db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac).with_for_update().one()


def suspend_destination(db: Session, email_hmac: str, reason: str) -> int:
    health = _health(db, email_hmac)
    health.state = "suspended"
    health.reason = reason
    db.query(DestinationVerification).filter(DestinationVerification.email_hmac == email_hmac).update(
        {DestinationVerification.verified_at: None, DestinationVerification.token_hash: None, DestinationVerification.token_expires_at: None},
        synchronize_session=False,
    )
    paused = (
        db.query(Alias)
        .filter(Alias.email_hmac == email_hmac, Alias.status == "active")
        .update({Alias.status: "pending"}, synchronize_session=False)
    )
    logger.warning("Destination suspendue (%s) : %d alias mis en attente.", reason, paused)
    return paused


def _delivered(db: Session, email_hmac: str, now: datetime) -> str:
    health = db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac).with_for_update().first()
    if health and health.state == "degraded":
        health.state = "healthy"
        health.reason = None
        health.soft_failures = 0
        health.relayed = 0
        health.first_soft_failure_at = None
        health.last_event_at = now
    return "delivered"


def note_deliveries(db: Session, recipients: list[str], confirmed: bool) -> None:
    now = _now()
    for recipient in dict.fromkeys(recipients):
        email_hmac = hash_email(recipient)
        if confirmed:
            _delivered(db, email_hmac, now)
        else:
            db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac, DestinationHealth.state == "degraded").update(
                {DestinationHealth.relayed: DestinationHealth.relayed + 1}, synchronize_session=False
            )
    db.commit()


def is_degraded(recipient: str) -> bool:
    try:
        with SideSession() as db:
            return db.query(DestinationHealth.email_hmac).filter(DestinationHealth.email_hmac == hash_email(recipient), DestinationHealth.state == "degraded").first() is not None
    except Exception as exc:
        logger.error("Lecture de l'état d'une destination impossible : %s", type(exc).__name__)
        return False


def _soft_failure(db: Session, email_hmac: str, now: datetime) -> str:
    health = _health(db, email_hmac)
    previous = health.last_event_at
    health.last_event_at = now
    if health.state == "suspended":
        return "suspended"
    if health.first_soft_failure_at is None or (previous is not None and now - previous > SOFT_FAILURE_WINDOW):
        health.first_soft_failure_at = now
        health.soft_failures = 0
        health.relayed = 0
    health.soft_failures += 1
    health.state = "degraded"
    persistent = health.soft_failures >= SOFT_FAILURE_THRESHOLD and now - health.first_soft_failure_at >= SOFT_FAILURE_WINDOW
    if persistent and health.soft_failures * 2 > (health.relayed or 0):
        suspend_destination(db, email_hmac, "soft_bounces")
        return "suspended"
    return "degraded"


def _hard_bounce(db: Session, email_hmac: str, now: datetime) -> str:
    health = _health(db, email_hmac)
    health.last_event_at = now
    suspend_destination(db, email_hmac, "hard_bounce")
    return "suspended"


def _complaint(db: Session, email_hmac: str, recipient: str, alias: Alias | None, now: datetime) -> str:
    health = _health(db, email_hmac)
    health.last_event_at = now
    if health.first_complaint_at is None or now - health.first_complaint_at > COMPLAINT_WINDOW:
        health.first_complaint_at = now
        health.complaints = 0
    health.complaints += 1
    repeated = health.complaints >= COMPLAINT_THRESHOLD
    if alias and alias.status == "active":
        alias.status = "disabled"
    if repeated:
        suspend_destination(db, email_hmac, "complaint")
    alias_email, account = (alias.alias_email, alias.key_id) if alias else (None, None)
    db.commit()
    if alias_email and not repeated and rate_limit.allow("complaint-notice", f"{account}:{email_hmac}", 1, DAY_SECONDS):
        try:
            email_service.send_alias_disabled_after_complaint(recipient, alias_email, f"{config.FRONTEND_URL}/dashboard")
        except Exception as exc:
            logger.error("Envoi de l'avis de signalement impossible : %s", type(exc).__name__)
    return "suspended" if repeated else "alias_disabled"


def _destination_event(db: Session, name: str, severity: str, reason: str, recipient: str, alias: Alias | None) -> str:
    now = _now()
    email_hmac = hash_email(recipient)
    if name == "delivered":
        return _delivered(db, email_hmac, now)
    if name == "complained" or reason == "suppress-complaint":
        return _complaint(db, email_hmac, recipient, alias, now)
    if name != "failed":
        return "ignored"
    if severity == "permanent" and reason in HARD_BOUNCE_REASONS:
        return _hard_bounce(db, email_hmac, now)
    if reason in UNCOUNTED_REASONS:
        if severity == "permanent" and alias is not None:
            _forward_undelivered(db, alias, recipient)
        return "content_refused"
    outcome = _soft_failure(db, email_hmac, now)
    if severity == "permanent" and alias is not None:
        _forward_undelivered(db, alias, recipient)
    return outcome


def _notice_places(key_id: str, unreadable: bool) -> list | None:
    places = []
    for scope, limit in ((UNREADABLE_SCOPE, UNREADABLE_NOTICES_PER_DAY), (FORWARD_FAILURE_SCOPE, NOTICES_PER_DAY)) if unreadable else ((FORWARD_FAILURE_SCOPE, NOTICES_PER_DAY),):
        place = rate_limit.reserve(scope, key_id, limit, DAY_SECONDS)
        if place is None:
            rate_limit.release(places)
            return None
        places.append(place)
    return places


def _forward_undelivered(db: Session, alias: Alias, recipient: str, unreadable: bool = False, quiet: bool = False) -> str:
    db.execute(update(Alias).where(Alias.id == alias.id).values(undelivered_count=Alias.undelivered_count + 1))
    if quiet:
        return "counted"
    places = _notice_places(str(alias.key_id), unreadable)
    if places is None:
        return "counted"
    try:
        email_service.send_forward_undelivered(recipient, alias.alias_email)
    except Exception as exc:
        rate_limit.release(places)
        logger.error("Envoi de l'avis de message non remis impossible : %s", type(exc).__name__)
        return "counted"
    return "owner_notified"


def origin_alias(db: Session, origin: str) -> Alias | None:
    if not origin:
        return None
    return db.query(Alias).filter(Alias.alias_email == origin).first() or reply_service.route_alias(db, origin)


def content_refused(db: Session, origin: str, recipient: str, unreadable: bool = False, quiet: bool = False) -> dict:
    recipient = normalize_address(recipient)
    alias = origin_alias(db, normalize_address(origin))
    if alias is None or not recipient:
        return {"status": "ignored"}
    if hash_email(recipient) == alias.email_hmac:
        outcome = _forward_undelivered(db, alias, recipient, unreadable, quiet)
    else:
        outcome = _reply_failure(db, alias, recipient, "permanent")
    db.commit()
    return {"status": outcome}


def _complainant_hmac(recipient: str) -> str:
    domain = leak_service.registrable_domain(recipient) or recipient.rpartition("@")[2] or recipient
    return hash_email(f"reply-complaint-domain:{domain}")


def _new_complainant(db: Session, key: Key, recipient: str, now: datetime) -> bool:
    correspondent_hmac = _complainant_hmac(recipient)
    previous = db.query(ReplyComplaint).filter(ReplyComplaint.key_id == key.id, ReplyComplaint.correspondent_hmac == correspondent_hmac).first()
    if previous is None:
        db.add(ReplyComplaint(key_id=key.id, correspondent_hmac=correspondent_hmac, complained_at=now))
        return True
    if now - previous.complained_at <= COMPLAINT_WINDOW:
        return False
    previous.complained_at = now
    return True


def _reply_complaint(db: Session, alias: Alias, recipient: str, complained: bool) -> str:
    now = _now()
    token_hash = reply_service.route_hash(alias.id, recipient)
    db.query(ReplyRoute).filter(ReplyRoute.alias_id == alias.id, ReplyRoute.token_hash == token_hash).delete(synchronize_session=False)
    key = db.query(Key).filter(Key.id == alias.key_id).with_for_update().first()
    if not key:
        return "ignored"
    if not complained or not _new_complainant(db, key, recipient, now):
        return "route_removed"
    if key.reply_complaints_since is None or now - key.reply_complaints_since > COMPLAINT_WINDOW:
        key.reply_complaints_since = now
        key.reply_complaints = 0
    key.reply_complaints += 1
    if key.reply_complaints >= REPLY_COMPLAINT_THRESHOLD and key.status == "active" and not key.is_admin:
        key.status = "suspended"
        key.suspension_reason = "abuse"
        logger.warning("Clé suspendue : réponses signalées comme indésirables à répétition.")
        return "key_suspended"
    return "route_removed"


def _reply_failure(db: Session, alias: Alias, recipient: str, severity: str) -> str:
    if severity != "permanent":
        return "ignored"
    owner = destination_of(alias)
    verified = (
        db.query(DestinationVerification)
        .filter(DestinationVerification.key_id == alias.key_id, DestinationVerification.email_hmac == alias.email_hmac, DestinationVerification.verified_at.isnot(None))
        .first()
    )
    if not owner or not verified:
        return "ignored"
    if not rate_limit.allow("reply-failure-notice", str(alias.key_id), NOTICES_PER_DAY, DAY_SECONDS):
        return "ignored"
    try:
        email_service.send_reply_undelivered(owner, alias.alias_email, recipient)
    except Exception as exc:
        logger.error("Envoi de l'avis de non-remise impossible : %s", type(exc).__name__)
        return "ignored"
    return "owner_notified"


def handle_event(db: Session, event: dict) -> dict:
    name = str(event.get("event") or "").lower()
    severity = str(event.get("severity") or "").lower()
    reason = str(event.get("reason") or "").lower()
    recipient = normalize_address(str(event.get("recipient") or ""))
    message = event.get("message") if isinstance(event.get("message"), dict) else {}
    headers = message.get("headers") if isinstance(message.get("headers"), dict) else {}
    origin = normalize_address(str(headers.get("from") or ""))
    if not recipient or not name:
        return {"status": "ignored"}

    alias = origin_alias(db, origin)
    to_owner = alias is None or hash_email(recipient) == alias.email_hmac
    if to_owner:
        outcome = _destination_event(db, name, severity, reason, recipient, alias)
    elif name == "complained" or reason == "suppress-complaint":
        outcome = _reply_complaint(db, alias, recipient, complained=name == "complained")
    elif name == "failed":
        outcome = _reply_failure(db, alias, recipient, severity)
    else:
        outcome = "ignored"
    db.commit()
    return {"status": outcome}
