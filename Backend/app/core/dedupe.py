import hashlib
import hmac

from sqlalchemy import text

from app.core.config import HMAC_SECRET
from app.core.owners import address_owner
from app.db.session import side_engine

LEASE_SECONDS = 300
MESSAGE_RETENTION_SECONDS = 3 * 24 * 3600

CLAIMED = "claimed"
BUSY = "busy"
DONE = "done"

_PURGE_MESSAGES = text("DELETE FROM inbound_messages WHERE claimed_at < now() - make_interval(secs => :age)")
_CLAIM_MESSAGE = text(
    """
    INSERT INTO inbound_messages (message_hash, claimed_at, owner_hash) VALUES (:message_hash, now(), :owner)
    ON CONFLICT (message_hash) DO UPDATE SET claimed_at = now()
        WHERE inbound_messages.completed_at IS NULL
          AND inbound_messages.claimed_at < now() - make_interval(secs => :lease)
    RETURNING message_hash
    """
)
_MESSAGE_COMPLETED = text("SELECT completed_at IS NOT NULL FROM inbound_messages WHERE message_hash = :message_hash")
_COMPLETE_MESSAGE = text(
    "UPDATE inbound_messages SET completed_at = date_trunc('hour', now()), claimed_at = date_trunc('hour', claimed_at), result = NULL"
    " WHERE message_hash = :message_hash"
)
_FORGET_MESSAGES = text("DELETE FROM inbound_messages WHERE owner_hash = ANY(:owners)")
_RELEASE_MESSAGE = text("DELETE FROM inbound_messages WHERE message_hash = :message_hash AND completed_at IS NULL")


def message_key(message_id: str, recipient: str, sender: str, authenticated: bool) -> str | None:
    identifier = "".join((message_id or "").split())
    if not identifier or not HMAC_SECRET:
        return None
    material = "\x00".join((identifier, recipient, sender, "authentifie" if authenticated else "non-authentifie"))
    return hmac.new(HMAC_SECRET.encode(), f"inbound:{material}".encode(), hashlib.sha256).hexdigest()


def claim_message(key: str, owner: str | None = None) -> str:
    with side_engine.begin() as conn:
        conn.execute(_PURGE_MESSAGES, {"age": MESSAGE_RETENTION_SECONDS})
        if conn.execute(_CLAIM_MESSAGE, {"message_hash": key, "lease": LEASE_SECONDS, "owner": address_owner(owner)}).first():
            return CLAIMED
        completed = conn.execute(_MESSAGE_COMPLETED, {"message_hash": key}).scalar()
    return DONE if completed else BUSY


def complete_message(key: str, result: str) -> None:
    with side_engine.begin() as conn:
        conn.execute(_COMPLETE_MESSAGE, {"message_hash": key})


def release_message(key: str) -> None:
    with side_engine.begin() as conn:
        conn.execute(_RELEASE_MESSAGE, {"message_hash": key})


def forget_messages(owners: list[str]) -> int:
    owners = [owner for owner in owners if owner]
    if not owners:
        return 0
    with side_engine.begin() as conn:
        return conn.execute(_FORGET_MESSAGES, {"owners": owners}).rowcount


def purge_messages() -> int:
    with side_engine.begin() as conn:
        return conn.execute(_PURGE_MESSAGES, {"age": MESSAGE_RETENTION_SECONDS}).rowcount
