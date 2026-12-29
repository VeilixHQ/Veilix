import hashlib
import logging
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import case, func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.config import FRONTEND_URL, INTERNAL_DOMAINS
from app.core.encryption import hash_email
from app.core.envelope import ALIAS_DESTINATION, CATCH_ALL_DESTINATION, DESTINATION_EMAIL, seal, unseal
from app.models.alias import Alias
from app.models.alias_move import AliasMove
from app.models.custom_domain import CustomDomain
from app.models.delivery import DestinationHealth
from app.models.destination import DestinationVerification
from app.services import email_service

logger = logging.getLogger("veilix.destination")

TOKEN_TTL = timedelta(hours=48)
SEND_WINDOW = timedelta(hours=24)
SEND_WINDOW_SECONDS = int(SEND_WINDOW.total_seconds())
RESEND_COOLDOWN = timedelta(minutes=2)
MAX_SENDS_PER_KEY_AND_DESTINATION = 3
MAX_SENDS_PER_DESTINATION = 6
MAX_PENDING_DESTINATIONS_PER_KEY = 5
REMOVED_PENDING_SCOPE = "dest-pending-removed"
SENDS_PER_KEY_AND_DESTINATION_SCOPE = "dest-confirm-key"
SENDS_PER_DESTINATION_SCOPE = "dest-confirm"
TOO_MANY_SENDS = "Trop d'e-mails de confirmation envoyés à cette adresse. Réessayez demain."
BOUNCE_SUSPENSIONS = ("hard_bounce", "soft_bounces")
KEY_LOCK_SPACE = 7340120
DESTINATION_LOCK_SPACE = 7340121

def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)

def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

def _find(db: Session, key_id: int, email_hmac: str) -> DestinationVerification | None:
    return (
        db.query(DestinationVerification)
        .filter(DestinationVerification.key_id == key_id, DestinationVerification.email_hmac == email_hmac)
        .first()
    )

def is_verified(db: Session, key_id: int, email_hmac: str) -> bool:
    record = _find(db, key_id, email_hmac)
    return bool(record and record.verified_at)

def mark_verified(db: Session, key_id: int, email_hmac: str) -> int:
    now = _now()
    record = _find(db, key_id, email_hmac)
    if not record:
        record = DestinationVerification(key_id=key_id, email_hmac=email_hmac, sent_in_window=0, created_at=now)
        db.add(record)
    record.verified_at = now
    record.token_hash = None
    record.token_expires_at = None
    db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac).update(
        {
            DestinationHealth.state: "healthy",
            DestinationHealth.reason: None,
            DestinationHealth.soft_failures: 0,
            DestinationHealth.first_soft_failure_at: None,
        },
        synchronize_session=False,
    )
    activated = (
        db.query(Alias)
        .filter(Alias.key_id == key_id, Alias.email_hmac == email_hmac, Alias.status == "pending")
        .update({Alias.status: "active"}, synchronize_session=False)
    )
    db.commit()
    return activated

def _serialize(db: Session, key_id: int, email_hmac: str) -> None:
    db.execute(text("SELECT pg_advisory_xact_lock(:space, :id)"), {"space": KEY_LOCK_SPACE, "id": key_id})
    db.execute(text("SELECT pg_advisory_xact_lock(:space, hashtext(:hmac))"), {"space": DESTINATION_LOCK_SPACE, "hmac": email_hmac})


def _suspension(db: Session, email_hmac: str) -> str | None:
    health = db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac).first()
    if not health or health.state != "suspended":
        return None
    return health.reason or "unknown"


def request_confirmation(db: Session, key_id: int, destination_email: str, email_hmac: str) -> None:
    from app.services.key_service import lock_account

    lock_account(db, key_id)
    _serialize(db, key_id, email_hmac)
    suspension = _suspension(db, email_hmac)
    if suspension is not None and suspension not in BOUNCE_SUSPENSIONS:
        db.rollback()
        return
    now = _now()
    window_start = now - SEND_WINDOW
    record = _find(db, key_id, email_hmac)
    if record is not None:
        db.refresh(record)
    if record and record.verified_at:
        _remember_email(db, record, key_id, destination_email)
        db.commit()
        return

    if not record:
        pending = (
            db.query(DestinationVerification)
            .filter(
                DestinationVerification.key_id == key_id,
                DestinationVerification.verified_at.is_(None),
                DestinationVerification.created_at > window_start,
            )
            .count()
        )
        removed_pending = rate_limit.count(REMOVED_PENDING_SCOPE, str(key_id), SEND_WINDOW_SECONDS)
        if pending + removed_pending >= MAX_PENDING_DESTINATIONS_PER_KEY:
            raise HTTPException(status_code=429, detail="Trop d'adresses en attente de confirmation. Réessayez plus tard.")
        record = DestinationVerification(key_id=key_id, email_hmac=email_hmac, sent_in_window=0, created_at=now)
        db.add(record)

    if record.last_sent_at and record.last_sent_at > now - RESEND_COOLDOWN:
        raise HTTPException(status_code=429, detail="Un e-mail de confirmation vient d'être envoyé. Patientez quelques minutes.")

    if record.window_started_at is None or record.window_started_at <= window_start:
        record.window_started_at = now
        record.sent_in_window = 0

    if record.sent_in_window >= MAX_SENDS_PER_KEY_AND_DESTINATION:
        raise HTTPException(status_code=429, detail=TOO_MANY_SENDS)

    first_send = rate_limit.count(SENDS_PER_KEY_AND_DESTINATION_SCOPE, f"{key_id}:{email_hmac}", SEND_WINDOW_SECONDS) == 0
    if not first_send and _sent_to_destination(db, email_hmac, window_start) >= MAX_SENDS_PER_DESTINATION:
        _hold_without_sending(db, record, key_id, destination_email)
        return
    reservations = _reserve_sending(key_id, email_hmac, first_send)
    if reservations is None:
        db.rollback()
        raise HTTPException(status_code=429, detail=TOO_MANY_SENDS)
    if not reservations:
        _hold_without_sending(db, record, key_id, destination_email)
        return

    token = secrets.token_urlsafe(32)
    try:
        _send_confirmation(db, destination_email, token)
    except BaseException:
        rate_limit.release(reservations)
        raise

    _remember_email(db, record, key_id, destination_email)
    record.token_hash = _hash_token(token)
    record.token_expires_at = now + TOKEN_TTL
    record.last_sent_at = now
    record.sent_in_window += 1
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=429, detail="Un e-mail de confirmation vient d'être envoyé. Patientez quelques minutes.")

def _send_confirmation(db: Session, destination_email: str, token: str) -> None:
    try:
        email_service.send_destination_confirmation(destination_email, f"{FRONTEND_URL}/confirm#token={token}")
    except Exception as exc:
        db.rollback()
        logger.error("Echec de l'envoi de confirmation : %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Envoi de l'e-mail de confirmation impossible. Réessayez plus tard.")


def _sent_to_destination(db: Session, email_hmac: str, window_start: datetime) -> int:
    return (
        db.query(func.coalesce(func.sum(DestinationVerification.sent_in_window), 0))
        .filter(
            DestinationVerification.email_hmac == email_hmac,
            DestinationVerification.window_started_at > window_start,
        )
        .scalar()
    )


def _hold_without_sending(db: Session, record: DestinationVerification, key_id: int, destination_email: str) -> None:
    _remember_email(db, record, key_id, destination_email)
    db.commit()


def _reserve_sending(key_id: int, email_hmac: str, first_send: bool = False) -> list | None:
    per_key = rate_limit.reserve(SENDS_PER_KEY_AND_DESTINATION_SCOPE, f"{key_id}:{email_hmac}", MAX_SENDS_PER_KEY_AND_DESTINATION, SEND_WINDOW_SECONDS)
    if per_key is None:
        return None
    per_destination = rate_limit.reserve(SENDS_PER_DESTINATION_SCOPE, email_hmac, MAX_SENDS_PER_DESTINATION, SEND_WINDOW_SECONDS)
    if per_destination is None and not first_send:
        rate_limit.release([per_key])
        return []
    return [per_key, per_destination]


def confirm_destination(db: Session, token: str) -> int:
    record = (
        db.query(DestinationVerification)
        .filter(DestinationVerification.token_hash == _hash_token(token))
        .first()
    )
    if not record or not record.token_expires_at or record.token_expires_at < _now():
        raise HTTPException(status_code=400, detail="Lien de confirmation invalide, expiré ou déjà utilisé.")
    return mark_verified(db, record.key_id, record.email_hmac)


def _remember_email(db: Session, record: DestinationVerification, key_id: int, email: str) -> None:
    if not record.email_encrypted and email:
        record.email_encrypted = seal(db, key_id, email.strip(), DESTINATION_EMAIL)[0]


def _alias_email(db: Session, key_id: int, email_hmac: str) -> str | None:
    alias = db.query(Alias).filter(Alias.key_id == key_id, Alias.email_hmac == email_hmac).first()
    if not alias:
        return None
    return unseal(db, key_id, alias.destination_email, alias.key_version, context=ALIAS_DESTINATION)


def _email_of(db: Session, key_id: int, record: DestinationVerification | None, email_hmac: str) -> str | None:
    if record and record.email_encrypted:
        return unseal(db, key_id, record.email_encrypted, context=DESTINATION_EMAIL)
    return _alias_email(db, key_id, email_hmac)


def _destination_hmacs(db: Session, key_id: int) -> set[str]:
    aliases = db.query(Alias.email_hmac).filter(Alias.key_id == key_id)
    verifications = db.query(DestinationVerification.email_hmac).filter(DestinationVerification.key_id == key_id)
    catch_alls = db.query(CustomDomain.catch_all_destination_hmac).filter(CustomDomain.key_id == key_id, CustomDomain.catch_all_destination_hmac.isnot(None))
    return {email_hmac for (email_hmac,) in aliases.union(verifications, catch_alls).all() if email_hmac}


def _used_by_another_account(db: Session, key_id: int, email_hmac: str) -> bool:
    return any(
        query.first() is not None
        for query in (
            db.query(Alias.id).filter(Alias.email_hmac == email_hmac, Alias.key_id != key_id),
            db.query(DestinationVerification.id).filter(DestinationVerification.email_hmac == email_hmac, DestinationVerification.key_id != key_id),
            db.query(CustomDomain.id).filter(CustomDomain.catch_all_destination_hmac == email_hmac, CustomDomain.key_id != key_id),
        )
    )


def forget_delivery_health(db: Session, key_id: int) -> None:
    for email_hmac in _destination_hmacs(db, key_id):
        if _used_by_another_account(db, key_id, email_hmac):
            continue
        health = db.query(DestinationHealth).filter(DestinationHealth.email_hmac == email_hmac).with_for_update().first()
        if not health:
            continue
        db.delete(health)


def public_id(key_id: int, email_hmac: str) -> str:
    return hash_email(f"dest-id:{key_id}:{email_hmac}")[:32]


def list_destinations(db: Session, key_id: int) -> list[dict]:
    return [{name: value for name, value in item.items() if name != "email_hmac"} for item in _entries(db, key_id)]


def resolve_id(db: Session, key_id: int, destination_id: str) -> str:
    for item in _entries(db, key_id):
        if item["id"] == destination_id:
            return item["email_hmac"]
    raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")


def _seniority(record: DestinationVerification | None, item: dict) -> tuple:
    since = (record.verified_at or record.created_at) if record else None
    return (not item["verified"], since is None, since.replace(tzinfo=None) if since else None, item["email"])


def _entries(db: Session, key_id: int) -> list[dict]:
    records = {r.email_hmac: r for r in db.query(DestinationVerification).filter(DestinationVerification.key_id == key_id).all()}
    counts = dict(
        db.query(Alias.email_hmac, func.count(Alias.id)).filter(Alias.key_id == key_id).group_by(Alias.email_hmac).all()
    )
    result = []
    for email_hmac in set(records) | set(counts):
        record = records.get(email_hmac)
        email = _email_of(db, key_id, record, email_hmac)
        if not email:
            continue
        result.append({
            "id": public_id(key_id, email_hmac),
            "email_hmac": email_hmac,
            "email": email,
            "verified": bool(record and record.verified_at),
            "is_default": bool(record and record.is_default),
            "aliases": counts.get(email_hmac, 0),
            "created_at": record.created_at if record else None,
        })
    if result and not any(item["is_default"] for item in result):
        fallback = min(result, key=lambda item: _seniority(records.get(item["email_hmac"]), item))
        fallback["is_default"] = True
    result.sort(key=lambda item: (not item["is_default"], item["email"]))
    return result


def default_destination(db: Session, key_id: int) -> str | None:
    for item in list_destinations(db, key_id):
        if item["is_default"]:
            return item["email"]
    return None


def destination_by_id(db: Session, key_id: int, destination_id: str) -> str:
    for item in list_destinations(db, key_id):
        if item["id"] == destination_id:
            return item["email"]
    raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")


def validate_destination(db: Session, email: str) -> str:
    from app.services import domain_service

    destination = (email or "").strip()
    domain = destination.rpartition("@")[2].lower()
    if domain in INTERNAL_DOMAINS or domain_service.is_customer_domain(db, domain):
        raise HTTPException(status_code=400, detail="Une adresse Veilix ne peut pas servir de destination.")
    return destination


def set_default(db: Session, key_id: int, email_hmac: str) -> None:
    from app.services.key_service import lock_account

    lock_account(db, key_id)
    record = _find(db, key_id, email_hmac)
    if not record:
        email = _alias_email(db, key_id, email_hmac)
        if not email:
            raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")
        record = DestinationVerification(key_id=key_id, email_hmac=email_hmac, sent_in_window=0, created_at=_now())
        db.add(record)
        record.email_encrypted = seal(db, key_id, email, DESTINATION_EMAIL)[0]
        db.flush()
    db.query(DestinationVerification).filter(
        DestinationVerification.key_id == key_id, DestinationVerification.id != record.id
    ).update({DestinationVerification.is_default: False}, synchronize_session=False)
    record.is_default = True
    db.commit()


def add_destination(db: Session, key_id: int, email: str, limit: int | None) -> str:
    from app.services.key_service import lock_account

    destination = validate_destination(db, email)
    email_hmac = hash_email(destination)
    lock_account(db, key_id)
    _serialize(db, key_id, email_hmac)
    known = _entries(db, key_id)
    if limit is not None and email_hmac not in {item["email_hmac"] for item in known} and len(known) >= limit:
        raise HTTPException(status_code=403, detail="DESTINATION_LIMIT")
    had_default = any(item["is_default"] for item in known)
    request_confirmation(db, key_id, destination, email_hmac)
    record = _find(db, key_id, email_hmac)
    if record and not record.email_encrypted:
        record.email_encrypted = seal(db, key_id, destination, DESTINATION_EMAIL)[0]
        db.commit()
    if not had_default:
        set_default(db, key_id, email_hmac)
    return email_hmac


def _in_use(db: Session, key_id: int, email_hmac: str) -> bool:
    aliases = db.query(Alias.id).filter(Alias.key_id == key_id, Alias.email_hmac == email_hmac)
    catch_alls = db.query(CustomDomain.id).filter(CustomDomain.key_id == key_id, CustomDomain.catch_all_destination_hmac == email_hmac)
    return aliases.first() is not None or catch_alls.first() is not None


def remove_destination(db: Session, key_id: int, email_hmac: str) -> None:
    if _in_use(db, key_id, email_hmac):
        raise HTTPException(status_code=409, detail="DESTINATION_IN_USE")
    record = _find(db, key_id, email_hmac)
    if not record:
        raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")
    if record.verified_at is None and record.created_at > _now() - SEND_WINDOW:
        rate_limit.record(REMOVED_PENDING_SCOPE, str(key_id), SEND_WINDOW_SECONDS)
    was_default = record.is_default
    db.delete(record)
    db.commit()
    if was_default:
        _promote_default(db, key_id)


def _target(db: Session, key_id: int, email_hmac: str) -> str:
    record = _find(db, key_id, email_hmac)
    email = _email_of(db, key_id, record, email_hmac)
    if not email:
        raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")
    if record is None or record.verified_at is None:
        raise HTTPException(status_code=409, detail="DESTINATION_NOT_VERIFIED")
    return email


def redirect_aliases(db: Session, key_id: int, aliases, email: str, email_hmac: str) -> int:
    sealed, version = seal(db, key_id, email, ALIAS_DESTINATION)
    return aliases.update(
        {
            Alias.destination_email: sealed,
            Alias.key_version: version,
            Alias.email_hmac: email_hmac,
            Alias.action_epoch: Alias.action_epoch + 1,
            Alias.status: case((Alias.status == "pending", "active"), else_=Alias.status),
        },
        synchronize_session=False,
    )


def redirect_catch_alls(db: Session, key_id: int, domains, email: str, email_hmac: str) -> int:
    sealed, version = seal(db, key_id, email, CATCH_ALL_DESTINATION)
    return domains.update(
        {CustomDomain.catch_all_destination: sealed, CustomDomain.catch_all_key_version: version, CustomDomain.catch_all_destination_hmac: email_hmac},
        synchronize_session=False,
    )


def move_alias(db: Session, key_id: int, alias_id: int, target_hmac: str, limit: int | None) -> tuple[Alias, AliasMove | None]:
    from app.services import move_service
    from app.services.key_service import lock_account

    lock_account(db, key_id)
    alias = db.query(Alias).filter(Alias.id == alias_id, Alias.key_id == key_id).populate_existing().first()
    if alias is None:
        raise HTTPException(status_code=404, detail="Alias introuvable")
    email = _target(db, key_id, target_hmac)
    move = None
    if alias.email_hmac != target_hmac:
        source_hmac = alias.email_hmac
        others = {row[0] for row in db.query(Alias.email_hmac).filter(Alias.key_id == key_id, Alias.id != alias_id).distinct()}
        if limit is not None and len(others | {target_hmac}) > max(limit, len(others | {alias.email_hmac})):
            raise HTTPException(status_code=403, detail="DESTINATION_LIMIT")
        redirect_aliases(db, key_id, db.query(Alias).filter(Alias.id == alias_id, Alias.key_id == key_id), email, target_hmac)
        move = move_service.remember(db, key_id, source_hmac, target_hmac, [alias_id])
    db.commit()
    db.refresh(alias)
    return alias, move


def move_all(db: Session, key_id: int, source_hmac: str, target_hmac: str) -> tuple[int, AliasMove | None]:
    from app.services import move_service
    from app.services.key_service import lock_account

    lock_account(db, key_id)
    if source_hmac == target_hmac:
        raise HTTPException(status_code=400, detail="DESTINATION_SAME")
    email = _target(db, key_id, target_hmac)
    aliases = db.query(Alias).filter(Alias.key_id == key_id, Alias.email_hmac == source_hmac)
    domains = db.query(CustomDomain).filter(CustomDomain.key_id == key_id, CustomDomain.catch_all_destination_hmac == source_hmac)
    alias_ids = [number for (number,) in aliases.with_entities(Alias.id)]
    domain_ids = [number for (number,) in domains.with_entities(CustomDomain.id)]
    move = move_service.remember(db, key_id, source_hmac, target_hmac, alias_ids, domain_ids)
    moved = redirect_aliases(db, key_id, aliases, email, target_hmac) + redirect_catch_alls(db, key_id, domains, email, target_hmac)
    db.commit()
    return moved, move


def _promote_default(db: Session, key_id: int) -> None:
    successor = next((item for item in _entries(db, key_id) if item["is_default"]), None)
    if successor is not None:
        set_default(db, key_id, successor["email_hmac"])


def resend(db: Session, key_id: int, email_hmac: str) -> None:
    record = _find(db, key_id, email_hmac)
    if record and record.verified_at:
        raise HTTPException(status_code=400, detail="Cette adresse est déjà confirmée.")
    email = _email_of(db, key_id, record, email_hmac)
    if not email:
        raise HTTPException(status_code=404, detail="DESTINATION_NOT_FOUND")
    request_confirmation(db, key_id, email, email_hmac)
