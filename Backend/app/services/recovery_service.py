import hashlib
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.key import Key
from app.models.recovery import RecoveryMethod
from app.schemas.recovery import RecoveryCreate

MAX_METHODS_PER_KEY = 10


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def lookup_hash(lookup_id: str) -> str:
    return hashlib.sha256(f"veilix-recovery:{lookup_id}".encode()).hexdigest()


def list_methods(db: Session, key: Key) -> list[RecoveryMethod]:
    return db.query(RecoveryMethod).filter(RecoveryMethod.key_id == key.id).order_by(RecoveryMethod.created_at.desc()).all()


def add_method(db: Session, key: Key, body: RecoveryCreate) -> RecoveryMethod:
    if db.query(RecoveryMethod).filter(RecoveryMethod.key_id == key.id).count() >= MAX_METHODS_PER_KEY:
        raise HTTPException(status_code=403, detail="RECOVERY_LIMIT")
    label = (body.label or "").strip()[:64] or None
    record = RecoveryMethod(key_id=key.id, kind=body.kind, lookup_hash=lookup_hash(body.lookup_id), sealed_secret=body.sealed_secret, label=label, created_at=_now())
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="RECOVERY_EXISTS")
    db.refresh(record)
    return record


def remove_method(db: Session, key: Key, method_id: int) -> None:
    record = db.query(RecoveryMethod).filter(RecoveryMethod.id == method_id, RecoveryMethod.key_id == key.id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Moyen de récupération introuvable")
    db.delete(record)
    db.commit()


def unlock(db: Session, lookup_id: str) -> RecoveryMethod:
    record = db.query(RecoveryMethod).filter(RecoveryMethod.lookup_hash == lookup_hash(lookup_id)).first()
    if not record:
        raise HTTPException(status_code=404, detail="RECOVERY_UNKNOWN")
    record.last_used_at = _now()
    db.commit()
    db.refresh(record)
    return record
