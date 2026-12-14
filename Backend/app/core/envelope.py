import base64
import os
import threading
import time
from collections import OrderedDict
from datetime import datetime, timezone

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, object_session

from app.core import config, kek
from app.models.key import Key
from app.models.service_key import ServiceKey

V3_PREFIX = "v3:"
SERVICE_PREFIX = "s1:"
SERVICE_KEY_NAME = "service"
SERVICE_OWNER = 0
BETA_SIGNUP_EMAIL = "beta_signups.email"
LAUNCH_SIGNUP_EMAIL = "launch_signups.email"
BETA_FEEDBACK_ANSWERS = "beta_feedback.answers"
V3_VERSION = 3
DEK_BYTES = 32
NONCE_BYTES = 12
CACHE_MAX = 2048

_cache: "OrderedDict[str, tuple[int, bytes, float]]" = OrderedDict()
_lock = threading.Lock()


def _aad(owner_id: int) -> bytes:
    return f"veilix-owner:{owner_id}".encode()


def _service_aad(purpose: str) -> bytes:
    return f"veilix-service:{purpose}".encode()


def _cached(wrapped: str) -> bytes | None:
    with _lock:
        entry = _cache.get(wrapped)
        if not entry:
            return None
        _, dek, expires = entry
        if expires < time.monotonic():
            _cache.pop(wrapped, None)
            return None
        _cache.move_to_end(wrapped)
        return dek


def _remember(owner_id: int, wrapped: str, dek: bytes) -> None:
    if config.DEK_CACHE_SECONDS <= 0:
        return
    with _lock:
        _cache[wrapped] = (owner_id, dek, time.monotonic() + config.DEK_CACHE_SECONDS)
        _cache.move_to_end(wrapped)
        while len(_cache) > CACHE_MAX:
            _cache.popitem(last=False)


def forget(owner_id: int | None = None) -> None:
    with _lock:
        if owner_id is None:
            _cache.clear()
            return
        for wrapped in [w for w, entry in _cache.items() if entry[0] == owner_id]:
            _cache.pop(wrapped, None)


def _stored_wrapped(db: Session, owner_id: int) -> str | None:
    return db.query(Key.dek_wrapped).filter(Key.id == owner_id).scalar()


def _unavailable() -> HTTPException:
    return HTTPException(status_code=503, detail="Service de chiffrement indisponible, réessayez plus tard.")


def _unwrap(owner_id: int, wrapped: str) -> bytes:
    cached = _cached(wrapped)
    if cached:
        return cached
    try:
        dek = kek.unwrap(wrapped)
    except kek.KekError:
        raise _unavailable()
    _remember(owner_id, wrapped, dek)
    return dek


def _dek(db: Session, owner_id: int, create: bool) -> bytes | None:
    wrapped = _stored_wrapped(db, owner_id)
    if wrapped:
        return _unwrap(owner_id, wrapped)
    if not create:
        return None
    fresh = os.urandom(DEK_BYTES)
    try:
        candidate = kek.wrap(fresh)
    except kek.KekError:
        raise _unavailable()
    db.query(Key).filter(Key.id == owner_id, Key.dek_wrapped.is_(None)).update({Key.dek_wrapped: candidate}, synchronize_session=False)
    db.flush()
    wrapped = _stored_wrapped(db, owner_id)
    if not wrapped:
        raise HTTPException(status_code=500, detail="Clé de chiffrement introuvable pour ce compte.")
    if wrapped == candidate:
        return fresh
    return _unwrap(owner_id, wrapped)


def _stored_service_wrapped(db: Session) -> str | None:
    return db.query(ServiceKey.dek_wrapped).filter(ServiceKey.name == SERVICE_KEY_NAME).scalar()


def _service_dek(db: Session, create: bool) -> bytes | None:
    wrapped = _stored_service_wrapped(db)
    if wrapped:
        return _unwrap(SERVICE_OWNER, wrapped)
    if not create:
        return None
    fresh = os.urandom(DEK_BYTES)
    try:
        candidate = kek.wrap(fresh)
    except kek.KekError:
        raise _unavailable()
    created_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(insert(ServiceKey).values(name=SERVICE_KEY_NAME, dek_wrapped=candidate, created_at=created_at).on_conflict_do_nothing(index_elements=["name"]))
    db.flush()
    wrapped = _stored_service_wrapped(db)
    if wrapped == candidate:
        return fresh
    return _unwrap(SERVICE_OWNER, wrapped)


def _encrypt(prefix: str, dek: bytes, aad: bytes, value: str) -> str:
    nonce = os.urandom(NONCE_BYTES)
    return prefix + base64.urlsafe_b64encode(nonce + AESGCM(dek).encrypt(nonce, value.encode(), aad)).decode()


def _unrecognized() -> HTTPException:
    return HTTPException(status_code=500, detail="Erreur de déchiffrement — format de données non reconnu.")


def _decrypt(prefix: str, dek: bytes, aad: bytes, value: str) -> str:
    try:
        raw = base64.urlsafe_b64decode(value[len(prefix):])
        return AESGCM(dek).decrypt(raw[:NONCE_BYTES], raw[NONCE_BYTES:], aad).decode()
    except (InvalidTag, ValueError):
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé incorrecte ou données corrompues.")


def seal(db: Session, owner_id: int, value: str | None) -> tuple[str | None, int]:
    if not value:
        return value, V3_VERSION
    return _encrypt(V3_PREFIX, _dek(db, owner_id, create=True), _aad(owner_id), value), V3_VERSION


def unseal(db: Session, owner_id: int, value: str | None, version: int = 1) -> str | None:
    if not value:
        return value
    if not value.startswith(V3_PREFIX):
        raise _unrecognized()
    dek = _dek(db, owner_id, create=False)
    if dek is None:
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé du compte absente.")
    return _decrypt(V3_PREFIX, dek, _aad(owner_id), value)


def seal_service(db: Session, purpose: str, value: str) -> str:
    if not value:
        return value
    return _encrypt(SERVICE_PREFIX, _service_dek(db, create=True), _service_aad(purpose), value)


def unseal_service(db: Session, purpose: str, value: str) -> str:
    if not value:
        return value
    if not value.startswith(SERVICE_PREFIX):
        raise _unrecognized()
    dek = _service_dek(db, create=False)
    if dek is None:
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé de service absente.")
    return _decrypt(SERVICE_PREFIX, dek, _service_aad(purpose), value)


def is_service_sealed(value: str | None) -> bool:
    return bool(value) and value.startswith(SERVICE_PREFIX)


def is_sealed(value: str | None) -> bool:
    return bool(value) and value.startswith(V3_PREFIX)


def rewrap(db: Session, key: Key | ServiceKey, provider: str) -> bool:
    if not key.dek_wrapped or kek.provider_of(key.dek_wrapped) == provider:
        return False
    dek = kek.unwrap(key.dek_wrapped, migration=True)
    key.dek_wrapped = kek.wrap(dek, provider)
    return True


def contact_of(key: Key) -> str | None:
    if not key.contact_email:
        return None
    return unseal(object_session(key), key.id, key.contact_email, 2)
