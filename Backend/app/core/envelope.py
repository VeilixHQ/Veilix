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
V4_PREFIX = "v4:"
SERVICE_PREFIX = "s1:"
SERVICE_KEY_NAME = "service"
SERVICE_OWNER = 0
BETA_SIGNUP_EMAIL = "beta_signups.email"
LAUNCH_SIGNUP_EMAIL = "launch_signups.email"
INTEREST_SIGNUP_EMAIL = "interest_signups.email"
BETA_FEEDBACK_ANSWERS = "beta_feedback.answers"
V3_VERSION = 3
V4_VERSION = 4
ALIAS_DESTINATION = "aliases.destination_email"
ALIAS_SITES = "aliases.sites"
DESTINATION_EMAIL = "destination_verifications.email_encrypted"
REPLY_SENDER = "reply_routes.sender_email"
REPLY_THREAD = "reply_routes.thread"
CONTACT_EMAIL = "keys.contact_email"
BLOCKED_PATTERN = "blocked_senders.pattern_encrypted"
CATCH_ALL_DESTINATION = "custom_domains.catch_all_destination"
PGP_PUBLIC_KEY = "keys.pgp_public_key"
PGP_FINGERPRINT = "keys.pgp_fingerprint"
CONTEXTS = frozenset({ALIAS_DESTINATION, ALIAS_SITES, DESTINATION_EMAIL, REPLY_SENDER, REPLY_THREAD, CONTACT_EMAIL, BLOCKED_PATTERN, CATCH_ALL_DESTINATION, PGP_PUBLIC_KEY, PGP_FINGERPRINT})
DEK_BYTES = 32
NONCE_BYTES = 12
CACHE_MAX = 2048

_cache: "OrderedDict[tuple[int, str], tuple[bytes, float]]" = OrderedDict()
_lock = threading.Lock()


def _aad(owner_id: int) -> bytes:
    return f"veilix-owner:{owner_id}".encode()


def _bound_aad(context: str, owner_id: int) -> bytes:
    if context not in CONTEXTS:
        raise ValueError(f"Contexte de chiffrement inconnu : {context}")
    return f"veilix-v4|{context}|{owner_id}".encode()


def _service_aad(purpose: str) -> bytes:
    return f"veilix-service:{purpose}".encode()


def _key_context(owner_id: int) -> str:
    return f"veilix-key|keys.dek_wrapped|{owner_id}"


def _service_key_context(name: str) -> str:
    return f"veilix-key|service_keys.dek_wrapped|{name}"


def _cached(owner_id: int, wrapped: str) -> bytes | None:
    with _lock:
        entry = _cache.get((owner_id, wrapped))
        if not entry:
            return None
        dek, expires = entry
        if expires < time.monotonic():
            _cache.pop((owner_id, wrapped), None)
            return None
        _cache.move_to_end((owner_id, wrapped))
        return dek


def _remember(owner_id: int, wrapped: str, dek: bytes) -> None:
    if config.DEK_CACHE_SECONDS <= 0:
        return
    with _lock:
        _cache[(owner_id, wrapped)] = (dek, time.monotonic() + config.DEK_CACHE_SECONDS)
        _cache.move_to_end((owner_id, wrapped))
        while len(_cache) > CACHE_MAX:
            _cache.popitem(last=False)


def forget(owner_id: int | None = None) -> None:
    with _lock:
        if owner_id is None:
            _cache.clear()
            return
        for entry in [entry for entry in _cache if entry[0] == owner_id]:
            _cache.pop(entry, None)


def forget_expired() -> int:
    now = time.monotonic()
    with _lock:
        expired = [entry for entry, (_, expires) in _cache.items() if expires < now]
        for entry in expired:
            _cache.pop(entry, None)
    return len(expired)


def _stored_wrapped(db: Session, owner_id: int) -> str | None:
    return db.query(Key.dek_wrapped).filter(Key.id == owner_id).scalar()


def _unavailable() -> HTTPException:
    return HTTPException(status_code=503, detail="Service de chiffrement indisponible, réessayez plus tard.")


def _unwrap(owner_id: int, wrapped: str, context: str) -> bytes:
    cached = _cached(owner_id, wrapped)
    if cached:
        return cached
    try:
        dek = kek.unwrap(wrapped, context)
    except kek.KekError:
        raise _unavailable()
    _remember(owner_id, wrapped, dek)
    return dek


def _dek(db: Session, owner_id: int, create: bool) -> bytes | None:
    context = _key_context(owner_id)
    wrapped = _stored_wrapped(db, owner_id)
    if wrapped:
        return _unwrap(owner_id, wrapped, context)
    if not create:
        return None
    fresh = os.urandom(DEK_BYTES)
    try:
        candidate = kek.wrap(fresh, context=context)
    except kek.KekError:
        raise _unavailable()
    db.query(Key).filter(Key.id == owner_id, Key.dek_wrapped.is_(None)).update({Key.dek_wrapped: candidate}, synchronize_session=False)
    db.flush()
    wrapped = _stored_wrapped(db, owner_id)
    if not wrapped:
        raise HTTPException(status_code=500, detail="Clé de chiffrement introuvable pour ce compte.")
    if wrapped == candidate:
        return fresh
    return _unwrap(owner_id, wrapped, context)


def _stored_service_wrapped(db: Session) -> str | None:
    return db.query(ServiceKey.dek_wrapped).filter(ServiceKey.name == SERVICE_KEY_NAME).scalar()


def _service_dek(db: Session, create: bool) -> bytes | None:
    context = _service_key_context(SERVICE_KEY_NAME)
    wrapped = _stored_service_wrapped(db)
    if wrapped:
        return _unwrap(SERVICE_OWNER, wrapped, context)
    if not create:
        return None
    fresh = os.urandom(DEK_BYTES)
    try:
        candidate = kek.wrap(fresh, context=context)
    except kek.KekError:
        raise _unavailable()
    created_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.execute(insert(ServiceKey).values(name=SERVICE_KEY_NAME, dek_wrapped=candidate, created_at=created_at).on_conflict_do_nothing(index_elements=["name"]))
    db.flush()
    wrapped = _stored_service_wrapped(db)
    if wrapped == candidate:
        return fresh
    return _unwrap(SERVICE_OWNER, wrapped, context)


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


def seal(db: Session, owner_id: int, value: str | None, context: str) -> tuple[str | None, int]:
    aad = _bound_aad(context, owner_id)
    if not value:
        return value, V4_VERSION
    return _encrypt(V4_PREFIX, _dek(db, owner_id, create=True), aad, value), V4_VERSION


def unseal(db: Session, owner_id: int, value: str | None, version: int = 1, *, context: str, legacy: bool = False) -> str | None:
    aad = _bound_aad(context, owner_id)
    if not value:
        return value
    if value.startswith(V4_PREFIX):
        prefix = V4_PREFIX
    elif value.startswith(V3_PREFIX) and (legacy or not config.ENCRYPTION_BOUND_ONLY):
        prefix, aad = V3_PREFIX, _aad(owner_id)
    else:
        raise _unrecognized()
    dek = _dek(db, owner_id, create=False)
    if dek is None:
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé du compte absente.")
    return _decrypt(prefix, dek, aad, value)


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


def unseal_service_for(db: Session, purpose: str, value: str, belongs) -> str:
    plain = unseal_service(db, purpose, value)
    if not belongs(plain):
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — valeur d'une autre ligne.")
    return plain


def seal_service_bytes(db: Session, purpose: str, data: bytes) -> bytes:
    nonce = os.urandom(NONCE_BYTES)
    return nonce + AESGCM(_service_dek(db, create=True)).encrypt(nonce, data, _service_aad(purpose))


def unseal_service_bytes(db: Session, purpose: str, blob: bytes) -> bytes:
    dek = _service_dek(db, create=False)
    if dek is None:
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé de service absente.")
    try:
        return AESGCM(dek).decrypt(blob[:NONCE_BYTES], blob[NONCE_BYTES:], _service_aad(purpose))
    except (InvalidTag, ValueError):
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — clé incorrecte ou données corrompues.")


def is_service_sealed(value: str | None) -> bool:
    return bool(value) and value.startswith(SERVICE_PREFIX)


def is_sealed(value: str | None) -> bool:
    return bool(value) and value.startswith((V3_PREFIX, V4_PREFIX))


def is_bound(value: str | None) -> bool:
    return bool(value) and value.startswith(V4_PREFIX)


def _owner_and_context(key: Key | ServiceKey) -> tuple[int, str]:
    if isinstance(key, ServiceKey):
        return SERVICE_OWNER, _service_key_context(key.name)
    return key.id, _key_context(key.id)


def needs_rewrap(wrapped: str | None, provider: str) -> bool:
    return bool(wrapped) and not (kek.provider_of(wrapped) == provider and kek.is_bound(wrapped) and kek.uses_current_key(wrapped))


def rewrap(db: Session, key: Key | ServiceKey, provider: str) -> bool:
    if not needs_rewrap(key.dek_wrapped, provider):
        return False
    owner_id, context = _owner_and_context(key)
    dek = kek.unwrap(key.dek_wrapped, context, migration=True)
    wrapped = kek.wrap(dek, provider, context)
    if kek.unwrap(wrapped, context, migration=True) != dek:
        raise kek.KekError("Relecture impossible de la clé ré-enveloppée.")
    key.dek_wrapped = wrapped
    forget(owner_id)
    return True


def replace_dek(db: Session, key: Key | ServiceKey) -> tuple[bytes, bytes]:
    owner_id, context = _owner_and_context(key)
    previous = kek.unwrap(key.dek_wrapped, context)
    fresh = os.urandom(DEK_BYTES)
    wrapped = kek.wrap(fresh, context=context)
    if kek.unwrap(wrapped, context) != fresh:
        raise kek.KekError("Relecture impossible de la nouvelle clé.")
    key.dek_wrapped = wrapped
    db.flush()
    forget(owner_id)
    return previous, fresh


def reseal(value: str, owner_id: int, context: str, previous: bytes, fresh: bytes) -> str:
    if not value.startswith(V4_PREFIX):
        raise _unrecognized()
    aad = _bound_aad(context, owner_id)
    return _encrypt(V4_PREFIX, fresh, aad, _decrypt(V4_PREFIX, previous, aad, value))


def reseal_service(value: str, purpose: str, previous: bytes, fresh: bytes) -> str:
    if not value.startswith(SERVICE_PREFIX):
        raise _unrecognized()
    aad = _service_aad(purpose)
    return _encrypt(SERVICE_PREFIX, fresh, aad, _decrypt(SERVICE_PREFIX, previous, aad, value))


def contact_of(key: Key) -> str | None:
    if not key.contact_email:
        return None
    return unseal(object_session(key), key.id, key.contact_email, 2, context=CONTACT_EMAIL)
