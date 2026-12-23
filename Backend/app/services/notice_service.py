import logging
import time
from datetime import datetime, timezone

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.encryption import hash_email
from app.core.envelope import contact_of
from app.core.security import mask_email
from app.models.alias_move import AliasMove
from app.models.key import Key
from app.services import email_service, move_service
from app.services.key_service import rotation_notice_recipients

logger = logging.getLogger("veilix.notice")

SCOPE = "account-notice"
DAY_SECONDS = 24 * 3600
NOTICES_PER_KIND_AND_DAY = 5
RETRY_DELAYS = (0, 3, 15)


def recipients(db: Session, key: Key) -> list[str]:
    return rotation_notice_recipients(db, key)


def _send(addresses: list[str], send, *details) -> None:
    moment = datetime.now(timezone.utc).replace(tzinfo=None)
    waiting = addresses
    for delay in RETRY_DELAYS:
        if not waiting:
            return
        time.sleep(delay)
        waiting = [address for address in waiting if not _sent(address, send, moment, details)]
    if waiting:
        logger.error("Avis de sécurité abandonné après %d essais.", len(RETRY_DELAYS))


def _sent(address: str, send, moment: datetime, details: tuple) -> bool:
    try:
        send(address, moment, *details)
        return True
    except email_service.SendRejected:
        logger.error("Avis de sécurité refusé pour cette adresse.")
        return True
    except Exception as exc:
        logger.error("Envoi d'un avis de sécurité impossible : %s", type(exc).__name__)
        return False


def _concerned(addresses: list[str], contact: str, hashes: tuple[str, ...]) -> list[str]:
    return [address for address in addresses if address.lower() == contact or hash_email(address) in hashes]


def aliases_moved(tasks: BackgroundTasks, db: Session, key: Key, addresses: list[str], move: AliasMove, source: str, target: str, count: int) -> None:
    contact = (contact_of(key) or "").strip().lower()
    old, new = source.strip().lower(), target.strip().lower()
    trusted = move_service.source_may_undo(db, move)
    details = (mask_email(source), mask_email(target), count)
    for address in _concerned(addresses, contact, (move.source_hmac, move.target_hmac)):
        link = None
        if address.lower() == contact and contact != new:
            link = move_service.undo_url(move, source, move_service.CONTACT)
        elif address.lower() == old and trusted:
            link = move_service.undo_url(move, source)
        tasks.add_task(_send, [address], email_service.send_aliases_moved, *details, link)


def move_undone(tasks: BackgroundTasks, db: Session, move: AliasMove, destination: str, count: int) -> None:
    key = db.get(Key, move.key_id)
    if key is not None:
        contact = (contact_of(key) or "").strip().lower()
        addresses = _concerned(recipients(db, key), contact, (move.source_hmac, move.target_hmac))
        final = bool(contact) and hash_email(contact) != move.source_hmac
        tasks.add_task(_send, addresses, email_service.send_move_undone, destination, count, final)


def access_added(tasks: BackgroundTasks, db: Session, key: Key, kind: str) -> None:
    if rate_limit.allow(SCOPE, f"{key.id}:{kind}", NOTICES_PER_KIND_AND_DAY, DAY_SECONDS):
        tasks.add_task(_send, recipients(db, key), email_service.send_access_added, kind)
