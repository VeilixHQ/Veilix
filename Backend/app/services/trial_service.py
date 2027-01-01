from datetime import datetime, timedelta

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core import config
from app.core.encryption import hash_email
from app.models.trial_card import TrialCard


def _mark(kind: str, value: str) -> str:
    return hash_email(f"essai:{kind}:{value.encode().hex()}")


def recorded(db: Session, subscription_id: str) -> bool:
    return db.query(TrialCard.card_hash).filter(TrialCard.subscription_hash == _mark("abonnement", subscription_id)).first() is not None


def claim(db: Session, fingerprint: str, subscription_id: str, now: datetime) -> bool:
    card, subscription = _mark("carte", fingerprint), _mark("abonnement", subscription_id)
    db.execute(insert(TrialCard).values(card_hash=card, subscription_hash=subscription, created_at=now).on_conflict_do_nothing(index_elements=["card_hash"]))
    return db.query(TrialCard.subscription_hash).filter(TrialCard.card_hash == card).scalar() == subscription


def purge(db: Session, now: datetime) -> int:
    limit = now - timedelta(days=config.TRIAL_CARD_DAYS)
    purged = db.query(TrialCard).filter(TrialCard.created_at < limit).delete(synchronize_session=False)
    db.commit()
    return purged
