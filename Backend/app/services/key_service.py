import logging
from datetime import datetime, timezone

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from fastapi import HTTPException
from app import plans
from app.models.alias import Alias
from app.models.alias_move import AliasMove
from app.models.api_token import ApiToken
from app.models.billing_notice import CONTRACT_NOTICE, BillingNotice
from app.models.custom_domain import CustomDomain
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.models.recovery import RecoveryMethod
from app.core import rate_limit
from app.core.envelope import contact_of
from app.core.keys import stored_key_id, is_stored_form
from app.services import email_service
from app.services.destination_service import list_destinations

logger = logging.getLogger("veilix.key")

ROTATIONS_PER_DAY = 3
NEVER_PAID = (None, "incomplete", "incomplete_expired")
PRESENTED_KEY = "presented_key"
PRESENTED_TOKEN = "presented_token"

def get_key_by_id(db: Session, key_id: str) -> Key | None:
    if not key_id or is_stored_form(key_id):
        return None
    return db.query(Key).filter(Key.key_id == stored_key_id(key_id)).first()

def require_active_key(db: Session, key_id: str) -> Key:
    key = get_key_by_id(db, key_id)
    if not key:
        raise HTTPException(status_code=401, detail="Clé inconnue")
    if key.status == "pending_payment":
        raise HTTPException(status_code=402, detail="PAYMENT_REQUIRED")
    if key.status != "active":
        raise HTTPException(status_code=403, detail="Clé suspendue")
    return key


def lock_presented_key(db: Session, key: Key, presented: str | None = None) -> Key:
    presented = presented or key.key_id
    locked = db.query(Key).filter(Key.id == key.id, Key.key_id == presented).populate_existing().with_for_update().first()
    if locked is None:
        db.rollback()
        raise HTTPException(status_code=401, detail="Clé inconnue")
    return locked


def lock_account(db: Session, key_id: int) -> Key:
    locked = db.query(Key).filter(Key.id == key_id).populate_existing().with_for_update().first()
    if locked is None:
        db.rollback()
        raise HTTPException(status_code=401, detail="Clé inconnue")
    presented = db.info.get(PRESENTED_KEY)
    token = db.info.get(PRESENTED_TOKEN)
    replaced = presented is not None and locked.key_id != presented
    revoked = token is not None and db.query(ApiToken.id).filter(ApiToken.id == token).first() is None
    if replaced or revoked:
        db.rollback()
        raise HTTPException(status_code=401, detail="Clé inconnue")
    return locked


def rotate_key(db: Session, key: Key, new_key_id: str) -> tuple[int, int, int]:
    if key.is_admin or key.key_id in plans.ADMIN_KEYS:
        raise HTTPException(status_code=409, detail="ADMIN_KEY_ROTATION")
    new_stored = stored_key_id(new_key_id)
    if new_stored == key.key_id or db.query(Key.id).filter(Key.key_id == new_stored).first():
        raise HTTPException(status_code=409, detail="KEY_TAKEN")
    presented = key.key_id
    try:
        locked = db.query(Key).filter(Key.id == key.id).populate_existing().with_for_update().one()
        if locked.key_id != presented:
            db.rollback()
            raise HTTPException(status_code=409, detail="KEY_CHANGED")
        removed = db.query(RecoveryMethod).filter(RecoveryMethod.key_id == locked.id).delete(synchronize_session=False)
        revoked = db.query(ApiToken).filter(ApiToken.key_id == locked.id).delete(synchronize_session=False)
        disabled = _evict_previous_holder(db, locked.id)
        db.query(AliasMove).filter(AliasMove.key_id == locked.id).update({AliasMove.key_renewed: True}, synchronize_session=False)
        locked.key_id = new_stored
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="KEY_TAKEN")
    except Exception:
        db.rollback()
        raise
    return removed, revoked, disabled


def _evict_previous_holder(db: Session, key_id: int) -> int:
    db.query(DestinationVerification).filter(
        DestinationVerification.key_id == key_id, DestinationVerification.verified_at.is_(None)
    ).update({DestinationVerification.token_hash: None, DestinationVerification.token_expires_at: None}, synchronize_session=False)
    db.query(DestinationVerification).filter(DestinationVerification.key_id == key_id).update({DestinationVerification.is_default: False}, synchronize_session=False)
    db.query(Alias).filter(Alias.key_id == key_id).update({Alias.action_epoch: Alias.action_epoch + 1}, synchronize_session=False)
    return (
        db.query(CustomDomain)
        .filter(CustomDomain.key_id == key_id, CustomDomain.catch_all.is_(True))
        .update({CustomDomain.catch_all: False}, synchronize_session=False)
    )


def reserve_rotation(key: Key):
    return rate_limit.reserve_or_refuse("key-rotate-account", str(key.id), ROTATIONS_PER_DAY, 24 * 3600, "Trop de renouvellements. Réessayez demain.")


def contact_may_be_written(db: Session, key: Key) -> bool:
    if key.status != "pending_payment" or key.payment_requested_at is not None:
        return True
    if key.subscription_status == "canceled":
        return db.query(BillingNotice.id).filter_by(key_id=key.id, kind=CONTRACT_NOTICE).first() is not None
    return key.subscription_status not in NEVER_PAID


def rotation_notice_recipients(db: Session, key: Key) -> list[str]:
    addresses = [contact_of(key) if contact_may_be_written(db, key) else None] + [item["email"] for item in list_destinations(db, key.id) if item["verified"]]
    unique: dict[str, str] = {}
    for address in addresses:
        if address and address.strip().lower() not in unique:
            unique[address.strip().lower()] = address.strip()
    return list(unique.values())


def send_rotation_notice(addresses: list[str]) -> None:
    moment = datetime.now(timezone.utc).replace(tzinfo=None)
    for address in addresses:
        try:
            email_service.send_key_rotated(address, moment)
        except Exception as exc:
            logger.error("Envoi de l'avis de renouvellement impossible : %s", type(exc).__name__)
