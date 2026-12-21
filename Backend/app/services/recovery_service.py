import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config, webauthn
from app.models.key import Key
from app.models.recovery import RecoveryMethod, WebauthnChallenge
from app.schemas.recovery import RecoveryCreate, UnlockRequest
from app.services.key_service import lock_presented_key

CHALLENGE_BYTES = 32

MAX_METHODS_PER_KEY = 10


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def lookup_hash(lookup_id: str) -> str:
    return hashlib.sha256(f"veilix-recovery:{lookup_id}".encode()).hexdigest()


def list_methods(db: Session, key: Key) -> list[RecoveryMethod]:
    return db.query(RecoveryMethod).filter(RecoveryMethod.key_id == key.id).order_by(RecoveryMethod.created_at.desc()).all()


def _check_public_key(body: RecoveryCreate) -> None:
    if body.kind == "passkey":
        if not body.public_key or body.public_key_alg is None:
            raise HTTPException(status_code=422, detail="PASSKEY_PUBLIC_KEY_REQUIRED")
        try:
            webauthn.load_public_key(body.public_key, body.public_key_alg)
        except webauthn.WebauthnError as error:
            raise HTTPException(status_code=422, detail=error.code)


def check_new_methods(db: Session, methods: list[RecoveryCreate]) -> None:
    hashes = [lookup_hash(method.lookup_id) for method in methods]
    for method in methods:
        _check_public_key(method)
    taken = db.query(RecoveryMethod.id).filter(RecoveryMethod.lookup_hash.in_(hashes)).first() if hashes else None
    if len(set(hashes)) != len(hashes) or taken:
        raise HTTPException(status_code=422, detail="RECOVERY_EXISTS")


def add_method(db: Session, key: Key, body: RecoveryCreate) -> RecoveryMethod:
    key = lock_presented_key(db, key)
    if db.query(RecoveryMethod).filter(RecoveryMethod.key_id == key.id).count() >= MAX_METHODS_PER_KEY:
        raise HTTPException(status_code=403, detail="RECOVERY_LIMIT")
    _check_public_key(body)
    label = (body.label or "").strip()[:64] or None
    if db.query(RecoveryMethod.id).filter(RecoveryMethod.lookup_hash == lookup_hash(body.lookup_id)).first():
        raise HTTPException(status_code=409, detail="RECOVERY_EXISTS")
    record = RecoveryMethod(
        key_id=key.id,
        kind=body.kind,
        lookup_hash=lookup_hash(body.lookup_id),
        sealed_secret=body.sealed_secret,
        label=label,
        created_at=_now(),
        public_key=body.public_key if body.kind == "passkey" else None,
        public_key_alg=body.public_key_alg if body.kind == "passkey" else None,
        sign_count=0,
    )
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


def needs_renewal(record: RecoveryMethod) -> bool:
    return record.kind == "passkey" and not record.public_key


def renewal_deadline(record: RecoveryMethod) -> datetime | None:
    return config.PASSKEY_LEGACY_ACCEPTED_UNTIL if needs_renewal(record) else None


def _challenge_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def issue_challenge(db: Session) -> tuple[str, int]:
    now = _now()
    db.execute(delete(WebauthnChallenge).where(WebauthnChallenge.expires_at <= now))
    value = webauthn.b64url_encode(secrets.token_bytes(CHALLENGE_BYTES))
    lifetime = config.WEBAUTHN_CHALLENGE_SECONDS
    db.add(WebauthnChallenge(challenge_hash=_challenge_hash(value), expires_at=now + timedelta(seconds=lifetime), created_at=now))
    db.commit()
    return value, lifetime


def _consume_challenge(db: Session, value: str) -> None:
    row = db.execute(
        delete(WebauthnChallenge).where(WebauthnChallenge.challenge_hash == _challenge_hash(value)).returning(WebauthnChallenge.expires_at)
    ).first()
    db.commit()
    if not row or row.expires_at <= _now():
        raise webauthn.WebauthnError("PASSKEY_CHALLENGE")


def _verify_passkey(db: Session, record: RecoveryMethod, body: UnlockRequest) -> None:
    if not (body.client_data_json and body.authenticator_data and body.signature):
        raise HTTPException(status_code=401, detail="PASSKEY_ASSERTION_REQUIRED")
    try:
        client_data_raw = webauthn.b64url_decode(body.client_data_json)
        client = webauthn.parse_client_data(client_data_raw)
        _consume_challenge(db, client.challenge)
        webauthn.check_client_data(client, config.WEBAUTHN_ORIGIN)
        db.refresh(record, with_for_update=True)
        count = webauthn.verify_assertion(
            record.public_key,
            record.public_key_alg,
            client_data_raw,
            webauthn.b64url_decode(body.authenticator_data),
            webauthn.b64url_decode(body.signature),
            config.WEBAUTHN_RP_ID,
        )
        if not webauthn.counter_is_valid(record.sign_count or 0, count):
            raise webauthn.WebauthnError("PASSKEY_COUNTER")
    except webauthn.WebauthnError as error:
        db.rollback()
        raise HTTPException(status_code=401, detail=error.code)
    record.sign_count = max(record.sign_count or 0, count)


def unlock(db: Session, body: UnlockRequest) -> RecoveryMethod:
    record = db.query(RecoveryMethod).filter(RecoveryMethod.lookup_hash == lookup_hash(body.lookup_id)).first()
    if not record:
        raise HTTPException(status_code=404, detail="RECOVERY_UNKNOWN")
    if record.kind == "passkey" and record.public_key:
        _verify_passkey(db, record, body)
    elif needs_renewal(record) and (config.PASSKEY_LEGACY_ACCEPTED_UNTIL is None or _now() >= config.PASSKEY_LEGACY_ACCEPTED_UNTIL):
        raise HTTPException(status_code=410, detail="PASSKEY_RENEWAL_EXPIRED")
    record.last_used_at = _now()
    db.commit()
    db.refresh(record)
    return record
