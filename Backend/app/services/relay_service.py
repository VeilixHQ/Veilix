import asyncio
import hashlib
import hmac
import logging
from datetime import datetime, timedelta, timezone
from email import message_from_bytes, policy
from email.message import Message
from email.parser import BytesHeaderParser

from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core import config, envelope
from app.db.session import SessionLocal
from app.models.relay_copy import RelayCopy

logger = logging.getLogger("veilix.relay")

COPY_LIFETIME = timedelta(minutes=10)
COPY_PURPOSE = "relay_copies.payload"
PURGE_INTERVAL_SECONDS = 60
RELAY_TYPES = frozenset({
    "text/plain",
    "text/html",
    "text/csv",
    "text/calendar",
    "text/vcard",
    "text/x-vcard",
    "text/xml",
    "application/xml",
    "application/pdf",
    "application/ics",
    "application/rtf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.oasis.opendocument.text",
    "application/vnd.oasis.opendocument.spreadsheet",
    "application/pkcs7-signature",
    "application/x-pkcs7-signature",
    "application/pkcs7-mime",
    "application/vnd.apple.pkpass",
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/heic",
    "image/svg+xml",
    "image/bmp",
    "image/tiff",
    "audio/mpeg",
    "audio/ogg",
    "message/rfc822",
})


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _leaf_types(part: Message):
    if part.get_content_maintype() == "multipart":
        payload = part.get_payload()
        for child in payload if isinstance(payload, list) else []:
            yield from _leaf_types(child)
        return
    yield part.get_content_type()


def relay_accepts(mime: bytes) -> bool:
    try:
        message = message_from_bytes(mime, policy=policy.default)
    except (ValueError, TypeError, RecursionError):
        return False
    try:
        return all(kind in RELAY_TYPES for kind in _leaf_types(message))
    except RecursionError:
        return False


def _message_id(mime: bytes) -> str:
    headers = BytesHeaderParser(policy=policy.compat32).parsebytes(mime)
    return " ".join(str(headers.get("Message-ID", "") or "").split()).lower()


def _lookup(message_id: str, recipient: str) -> str:
    material = f"relay-copy:{' '.join(message_id.split()).lower()}:{recipient.strip().lower()}"
    return hmac.new(config.HMAC_SECRET.encode(), material.encode(), hashlib.sha256).hexdigest()


def _purpose(lookup: str) -> str:
    return f"{COPY_PURPOSE}:{lookup}"


def _purge(db: Session) -> int:
    return db.query(RelayCopy).filter(RelayCopy.expires_at < _now()).delete(synchronize_session=False)


def keep(mime: bytes, recipient: str) -> str | None:
    message_id = _message_id(mime)
    if not message_id or not config.HMAC_SECRET:
        return None
    lookup = _lookup(message_id, recipient)
    try:
        with SessionLocal() as db:
            _purge(db)
            payload = envelope.seal_service_bytes(db, _purpose(lookup), mime)
            db.merge(RelayCopy(lookup_hash=lookup, payload=payload, expires_at=_now() + COPY_LIFETIME))
            db.commit()
    except Exception as exc:
        logger.error("Copie de secours impossible : %s.", type(exc).__name__)
        return None
    return lookup


def discard(lookup: str | None) -> None:
    if not lookup:
        return
    try:
        with SessionLocal() as db:
            db.query(RelayCopy).filter(RelayCopy.lookup_hash == lookup).delete(synchronize_session=False)
            db.commit()
    except Exception as exc:
        logger.error("Suppression de la copie de secours impossible : %s.", type(exc).__name__)


def find(db: Session, message_id: str, recipient: str) -> tuple[str, bytes] | None:
    if not message_id or not config.HMAC_SECRET:
        return None
    lookup = _lookup(message_id, recipient)
    copy = db.get(RelayCopy, lookup)
    if copy is None:
        return None
    if copy.expires_at < _now():
        forget(db, lookup)
        return None
    return lookup, envelope.unseal_service_bytes(db, _purpose(lookup), copy.payload)


def forget(db: Session, lookup: str) -> None:
    db.query(RelayCopy).filter(RelayCopy.lookup_hash == lookup).delete(synchronize_session=False)
    db.commit()


def purge_expired() -> int:
    with SessionLocal() as db:
        removed = _purge(db)
        db.commit()
        return removed


async def purge_forever() -> None:
    while True:
        try:
            await run_in_threadpool(purge_expired)
        except Exception as exc:
            logger.error("Purge des copies de secours impossible : %s.", type(exc).__name__)
        await asyncio.sleep(PURGE_INTERVAL_SECONDS)
