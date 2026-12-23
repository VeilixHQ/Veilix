import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.models.api_token import API, EXTENSION, ApiToken
from app.models.key import Key
from app.plans import get_effective_plan, has_pack_features
from app.services import extension_service
from app.services.key_service import PRESENTED_TOKEN, lock_presented_key

TOKEN_PREFIX = "vlx_"
MAX_TOKENS_PER_KEY = 10
LIFETIME_DAYS = (30, 90, 365)
DEFAULT_LIFETIME_DAYS = 90
EXPIRED_KEPT_DAYS = 30


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _require_pack(key: Key) -> None:
    if not has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin)):
        raise HTTPException(status_code=403, detail="PACK_REQUIRED")


def list_tokens(db: Session, key: Key) -> list[ApiToken]:
    return db.query(ApiToken).filter(ApiToken.key_id == key.id, ApiToken.kind == API).order_by(ApiToken.created_at.desc()).all()


def create_token(db: Session, key: Key, name: str, lifetime_days: int = DEFAULT_LIFETIME_DAYS) -> tuple[ApiToken, str]:
    if lifetime_days not in LIFETIME_DAYS:
        raise HTTPException(status_code=422, detail="TOKEN_LIFETIME")
    _require_pack(key)
    key = lock_presented_key(db, key)
    if db.query(ApiToken).filter(ApiToken.key_id == key.id, ApiToken.kind == API).count() >= MAX_TOKENS_PER_KEY:
        raise HTTPException(status_code=403, detail="TOKEN_LIMIT")
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    record = ApiToken(key_id=key.id, name=name.strip()[:64] or "API", token_hash=hash_token(token), prefix=token[:12], expires_at=_now() + timedelta(days=lifetime_days))
    db.add(record)
    db.commit()
    db.refresh(record)
    return record, token


def purge_expired() -> int:
    with SessionLocal() as db:
        removed = db.query(ApiToken).filter(ApiToken.expires_at <= _now() - timedelta(days=EXPIRED_KEPT_DAYS)).delete(synchronize_session=False)
        db.commit()
    return removed


def revoke_token(db: Session, key: Key, token_id: int) -> None:
    record = db.query(ApiToken).filter(ApiToken.id == token_id, ApiToken.key_id == key.id, ApiToken.kind == API).first()
    if not record:
        raise HTTPException(status_code=404, detail="Clé d'API introuvable")
    db.delete(record)
    db.commit()


def key_for_token(db: Session, token: str, method: str, path: str) -> Key:
    if not token.startswith(TOKEN_PREFIX) or len(token) > 128:
        raise HTTPException(status_code=401, detail="Unauthorized")
    record = db.query(ApiToken).filter(ApiToken.token_hash == hash_token(token)).first()
    now = _now()
    if not record or record.expires_at <= now:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if record.kind == EXTENSION and not extension_service.reachable(method, path):
        raise HTTPException(status_code=403, detail="KEY_REQUIRED")
    key = db.get(Key, record.key_id)
    if not key:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if key.status == "pending_payment":
        raise HTTPException(status_code=402, detail="PAYMENT_REQUIRED")
    if key.status != "active":
        raise HTTPException(status_code=403, detail="Clé suspendue")
    if record.kind == EXTENSION:
        extension_service.require_device_slot(db, key, record)
    else:
        _require_pack(key)
    db.info[PRESENTED_TOKEN] = record.id
    if record.last_used_on != now.date():
        record.last_used_on = now.date()
        if record.kind == EXTENSION:
            record.expires_at = now + timedelta(days=extension_service.IDLE_DAYS)
        db.commit()
    return key

