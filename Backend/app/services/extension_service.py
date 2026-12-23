import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Query, Session

from app.models.api_token import EXTENSION, ApiToken
from app.models.key import Key
from app.plans import extension_device_limit, get_effective_plan
from app.services.key_service import lock_presented_key

IDLE_DAYS = 90
PREFIX = "vlx_"
REACHABLE = (
    ("GET", re.compile(r"/key/me")),
    ("GET", re.compile(r"/domains")),
    ("GET", re.compile(r"/alias")),
    ("POST", re.compile(r"/alias")),
    ("PATCH", re.compile(r"/alias/\d+(/enable|/disable)?")),
    ("PUT", re.compile(r"/alias/\d+/sites")),
    ("DELETE", re.compile(r"/alias/\d+")),
)


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _devices(db: Session, key: Key) -> Query:
    return db.query(ApiToken).filter(ApiToken.key_id == key.id, ApiToken.kind == EXTENSION)


def reachable(method: str, path: str) -> bool:
    return any(method == allowed and pattern.fullmatch(path) for allowed, pattern in REACHABLE)


def limit_of(key: Key) -> int | None:
    return extension_device_limit(get_effective_plan(key.key_id, key.plan, key.is_admin))


def list_devices(db: Session, key: Key) -> list[ApiToken]:
    return _devices(db, key).filter(ApiToken.expires_at > _now()).order_by(ApiToken.id).all()


def require_device_slot(db: Session, key: Key, device: ApiToken) -> None:
    limit = limit_of(key)
    if limit is not None and device.id not in [item.id for item in list_devices(db, key)[:limit]]:
        raise HTTPException(status_code=403, detail="DEVICE_LIMIT")


def connect(db: Session, key: Key, token_hash: str, name: str) -> tuple[ApiToken, bool]:
    key = lock_presented_key(db, key)
    known = _devices(db, key).filter(ApiToken.token_hash == token_hash, ApiToken.expires_at > _now()).first()
    if known:
        db.rollback()
        return known, False
    _devices(db, key).filter(ApiToken.expires_at <= _now()).delete(synchronize_session=False)
    limit = limit_of(key)
    if limit is not None and _devices(db, key).count() >= limit:
        db.rollback()
        raise HTTPException(status_code=403, detail="DEVICE_LIMIT")
    device = ApiToken(key_id=key.id, kind=EXTENSION, name=name.strip() or "Navigateur", token_hash=token_hash, prefix=PREFIX, expires_at=_now() + timedelta(days=IDLE_DAYS))
    db.add(device)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="DEVICE_TAKEN")
    db.refresh(device)
    return device, True


def disconnect(db: Session, key: Key, device_id: int) -> None:
    device = _devices(db, key).filter(ApiToken.id == device_id).first()
    if not device:
        raise HTTPException(status_code=404, detail="Appareil introuvable")
    db.delete(device)
    db.commit()


def close_session(db: Session, token_hash: str) -> None:
    db.query(ApiToken).filter(ApiToken.token_hash == token_hash, ApiToken.kind == EXTENSION).delete(synchronize_session=False)
    db.commit()
