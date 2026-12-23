import logging
from datetime import datetime, timezone

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.core import rate_limit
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


def recipients(db: Session, key: Key) -> list[str]:
    return rotation_notice_recipients(db, key)


def _send(addresses: list[str], send, *details) -> None:
    moment = datetime.now(timezone.utc).replace(tzinfo=None)
    for address in addresses:
        try:
            send(address, moment, *details)
        except Exception as exc:
            logger.error("Envoi d'un avis de sécurité impossible : %s", type(exc).__name__)


def aliases_moved(tasks: BackgroundTasks, db: Session, key: Key, addresses: list[str], move: AliasMove, source: str, target: str, count: int) -> None:
    contact = (contact_of(key) or "").strip().lower()
    old, new = source.strip().lower(), target.strip().lower()
    trusted = {contact} | ({old} if move_service.source_may_undo(db, move) else set())
    with_link = [address for address in addresses if address.lower() in trusted - {new}]
    without_link = [address for address in addresses if address not in with_link]
    details = (mask_email(source), mask_email(target), count)
    tasks.add_task(_send, with_link, email_service.send_aliases_moved, *details, move_service.undo_url(move, source))
    tasks.add_task(_send, without_link, email_service.send_aliases_moved, *details, None)


def move_undone(tasks: BackgroundTasks, db: Session, move: AliasMove, destination: str, count: int) -> None:
    key = db.get(Key, move.key_id)
    if key is not None:
        tasks.add_task(_send, recipients(db, key), email_service.send_move_undone, destination, count)


def access_added(tasks: BackgroundTasks, db: Session, key: Key, kind: str) -> None:
    if rate_limit.allow(SCOPE, f"{key.id}:{kind}", NOTICES_PER_KIND_AND_DAY, DAY_SECONDS):
        tasks.add_task(_send, recipients(db, key), email_service.send_access_added, kind)
