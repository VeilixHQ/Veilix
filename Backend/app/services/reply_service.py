import hashlib
import hmac
import json
import string

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import HMAC_SECRET, REPLY_DOMAIN
from app.core.encryption import hash_email
from app.core.envelope import REPLY_SENDER, REPLY_THREAD, seal, unseal
from app.models.alias import Alias
from app.models.reply_ban import ReplyBan
from app.models.reply_route import ReplyRoute
from app.services.beta_service import seat_identity

REPLY_PREFIX = "reply+"
TOKEN_LENGTH = 32
_HEX = set(string.hexdigits.lower())


def _secret() -> bytes:
    if not HMAC_SECRET:
        raise RuntimeError("HMAC_SECRET manquante dans les variables d'environnement.")
    return HMAC_SECRET.encode()


def _token(alias_id: int, sender: str) -> str:
    return hmac.new(_secret(), f"reply:{alias_id}:{sender}".encode(), hashlib.sha256).hexdigest()[:TOKEN_LENGTH]


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def route_hash(alias_id: int, sender: str) -> str:
    return _token_hash(_token(alias_id, sender))


def _store_route(db: Session, alias: Alias, token_hash: str, sender: str) -> bool:
    statement = (
        insert(ReplyRoute)
        .values(alias_id=alias.id, token_hash=token_hash, sender_email=seal(db, alias.key_id, sender, REPLY_SENDER)[0])
        .on_conflict_do_nothing(index_elements=[ReplyRoute.token_hash])
        .returning(ReplyRoute.id)
    )
    stored = db.execute(statement).first()
    db.commit()
    return stored is not None


def reply_address(db: Session, alias: Alias, sender: str) -> str:
    token = _token(alias.id, sender)
    token_hash = _token_hash(token)
    if not db.query(ReplyRoute.id).filter(ReplyRoute.token_hash == token_hash).first():
        _store_route(db, alias, token_hash, sender)
    return f"{REPLY_PREFIX}{token}@{REPLY_DOMAIN}"


def reply_token(recipient: str) -> str | None:
    local, _, domain = recipient.partition("@")
    if domain != REPLY_DOMAIN or not local.startswith(REPLY_PREFIX):
        return None
    return local[len(REPLY_PREFIX):]


def route_alias(db: Session, address: str) -> Alias | None:
    token = reply_token(address)
    if token is None or len(token) != TOKEN_LENGTH or not set(token) <= _HEX:
        return None
    route = db.query(ReplyRoute.alias_id).filter(ReplyRoute.token_hash == _token_hash(token)).first()
    return db.get(Alias, route[0]) if route else None


def find_route(db: Session, token: str) -> tuple[Alias, str] | None:
    if len(token) != TOKEN_LENGTH or not set(token) <= _HEX:
        return None
    route = db.query(ReplyRoute).filter(ReplyRoute.token_hash == _token_hash(token)).first()
    if not route:
        return None
    alias = db.get(Alias, route.alias_id)
    if not alias:
        return None
    return alias, unseal(db, alias.key_id, route.sender_email, context=REPLY_SENDER)


def correspondents(db: Session, alias: Alias) -> list[str]:
    routes = db.query(ReplyRoute.sender_email).filter(ReplyRoute.alias_id == alias.id).order_by(ReplyRoute.id)
    return sorted({unseal(db, alias.key_id, row[0], context=REPLY_SENDER) for row in routes})


def _ban_fingerprint(address: str) -> str:
    return hash_email(f"reply-ban:{seat_identity(address)}")


def ban_replies(db: Session, addresses) -> None:
    fingerprints = {_ban_fingerprint(address) for address in addresses if address}
    if fingerprints:
        db.execute(insert(ReplyBan).values([{"email_hmac": value} for value in sorted(fingerprints)]).on_conflict_do_nothing())


def replies_banned(db: Session, address: str) -> bool:
    return db.query(ReplyBan.email_hmac).filter(ReplyBan.email_hmac == _ban_fingerprint(address)).first() is not None


THREAD_DEPTH = 10
THREAD_SIDES = ("owner", "correspondent")


def _thread_of(db: Session, alias: Alias, route: ReplyRoute) -> dict[str, list[str]]:
    if not route.thread:
        return {side: [] for side in THREAD_SIDES}
    try:
        stored = json.loads(unseal(db, alias.key_id, route.thread, context=REPLY_THREAD) or "{}")
    except (ValueError, TypeError):
        stored = {}
    if not isinstance(stored, dict):
        stored = {}
    return {side: [value for value in stored.get(side) or [] if isinstance(value, str)][-THREAD_DEPTH:] for side in THREAD_SIDES}


def _exchange(db: Session, alias: Alias, token_hash: str, side: str, owner_id: str | None, correspondent_id: str | None) -> list[str]:
    route = db.query(ReplyRoute).filter(ReplyRoute.token_hash == token_hash).with_for_update().first()
    if route is None:
        return []
    thread = _thread_of(db, alias, route)
    known = list(thread[side])
    for name, value in (("owner", owner_id), ("correspondent", correspondent_id)):
        if value and value not in thread[name]:
            thread[name] = (thread[name] + [value])[-THREAD_DEPTH:]
    route.thread = seal(db, alias.key_id, json.dumps(thread, separators=(",", ":")), REPLY_THREAD)[0]
    db.commit()
    return known


def forward_thread(db: Session, alias: Alias, sender: str, original_id: str | None, forward_id: str | None) -> list[str]:
    return _exchange(db, alias, route_hash(alias.id, sender), "owner", forward_id, original_id)


def reply_thread(db: Session, alias: Alias, token: str, owner_id: str | None, reply_id: str | None) -> list[str]:
    return _exchange(db, alias, _token_hash(token), "correspondent", owner_id, reply_id)
