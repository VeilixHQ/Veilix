import base64
import binascii
import hashlib
import hmac
import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core import config
from app.core.encryption import hash_email
from app.core.envelope import DESTINATION_EMAIL, seal
from app.core.security import mask_email
from app.db.session import SessionLocal
from app.models.alias import Alias
from app.models.alias_move import AliasMove, AliasMoveItem
from app.models.custom_domain import CustomDomain
from app.models.destination import DestinationVerification
from app.models.key import Key

KIND = "undo"
LIFETIME = timedelta(days=7)
GROUPING = timedelta(hours=24)
SIGNATURE_LENGTH = 32
MOVES_PER_HOUR = 10
MOVES_PER_DAY = 30
SOURCE = "alias-move"
CONTACT = "alias-move-contact"
TOKEN_PATTERN = re.compile(rf"undo\.([0-9]{{1,12}})\.([A-Za-z0-9_-]{{4,430}})\.([0-9a-f]{{{SIGNATURE_LENGTH}}})")


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def is_undo(token: str) -> bool:
    return (token or "").strip().startswith(f"{KIND}.")


def remember(db: Session, key_id: int, source_hmac: str, target_hmac: str, alias_ids: list[int], domain_ids: list[int] = ()) -> AliasMove | None:
    if not alias_ids and not domain_ids:
        return None
    now = _now()
    move = (
        db.query(AliasMove)
        .filter(
            AliasMove.key_id == key_id,
            AliasMove.source_hmac == source_hmac,
            AliasMove.target_hmac == target_hmac,
            AliasMove.undone_at.is_(None),
            AliasMove.created_at > now - GROUPING,
        )
        .order_by(AliasMove.id.desc())
        .first()
    )
    fresh = move is None
    recoverable = not fresh and _source_items(db, move) != ([], [])
    if fresh:
        _enforce_limit(db, key_id, now)
        verified = {
            row.email_hmac: row.verified_at
            for row in db.query(DestinationVerification).filter(DestinationVerification.key_id == key_id, DestinationVerification.email_hmac == source_hmac)
        }
        move = AliasMove(key_id=key_id, source_hmac=source_hmac, target_hmac=target_hmac, source_verified_at=verified.get(source_hmac), created_at=now, expires_at=now + LIFETIME)
        db.add(move)
        db.flush()
    db.add_all([AliasMoveItem(move_id=move.id, alias_id=number) for number in alias_ids])
    db.add_all([AliasMoveItem(move_id=move.id, domain_id=number) for number in domain_ids])
    db.flush()
    return move if fresh or (not recoverable and _source_items(db, move) != ([], [])) else None


def _enforce_limit(db: Session, key_id: int, now: datetime) -> None:
    moves = db.query(AliasMove.id).filter(AliasMove.key_id == key_id, AliasMove.key_renewed.is_(False))
    for limit, window in ((MOVES_PER_HOUR, timedelta(hours=1)), (MOVES_PER_DAY, timedelta(days=1))):
        if moves.filter(AliasMove.created_at > now - window).count() >= limit:
            db.rollback()
            raise HTTPException(status_code=429, detail="MOVE_LIMIT")


def _verified_at(db: Session, key_id: int, email_hmac: str) -> datetime | None:
    return db.query(DestinationVerification.verified_at).filter(DestinationVerification.key_id == key_id, DestinationVerification.email_hmac == email_hmac).scalar()


def settled(db: Session, move: AliasMove, arbiter: bool) -> bool:
    undone = db.query(AliasMove.id).filter(AliasMove.key_id == move.key_id, AliasMove.source_hmac == move.source_hmac, AliasMove.undone_at.is_not(None), AliasMove.expires_at > _now())
    if not arbiter:
        undone = undone.filter(AliasMove.key_renewed.is_(True))
    return undone.first() is not None


def source_may_undo(db: Session, move: AliasMove, arbiter: bool) -> bool:
    target = _verified_at(db, move.key_id, move.target_hmac)
    if move.source_verified_at is None or (target is not None and target < move.source_verified_at):
        return False
    return not settled(db, move, arbiter) and _source_items(db, move) != ([], [])


def _items(db: Session, move: AliasMove) -> tuple[list[int], list[int]]:
    items = db.query(AliasMoveItem).filter(AliasMoveItem.move_id == move.id).all()
    return [item.alias_id for item in items if item.alias_id is not None], [item.domain_id for item in items if item.domain_id is not None]


def _givers(db: Session, move: AliasMove):
    older = AliasMove.source_verified_at.is_(None)
    if move.source_verified_at is not None:
        older = or_(older, AliasMove.source_verified_at < move.source_verified_at)
    return db.query(AliasMove).filter(AliasMove.key_id == move.key_id, AliasMove.id != move.id, AliasMove.target_hmac == move.source_hmac, AliasMove.undone_at.is_(None), AliasMove.expires_at > _now(), older)


def _source_items(db: Session, move: AliasMove) -> tuple[list[int], list[int]]:
    received = db.query(AliasMoveItem.alias_id, AliasMoveItem.domain_id).filter(AliasMoveItem.move_id.in_(_givers(db, move).with_entities(AliasMove.id))).all()
    aliases, domains = {row[0] for row in received}, {row[1] for row in received}
    alias_ids, domain_ids = _items(db, move)
    return [number for number in alias_ids if number not in aliases], [number for number in domain_ids if number not in domains]


def _pairs(items: tuple[list[int], list[int]]) -> set[tuple[str, int]]:
    return {("alias", number) for number in items[0]} | {("domain", number) for number in items[1]}


def earlier_holders(db: Session, move: AliasMove, arbiter) -> list[AliasMove]:
    wanted = _pairs(_items(db, move))
    found, seen, waiting = [], {move.id}, [move]
    while waiting:
        for giver in _givers(db, waiting.pop()).order_by(AliasMove.id.desc()).all():
            if giver.id in seen:
                continue
            seen.add(giver.id)
            shared = wanted & _pairs(_items(db, giver))
            own = shared & _pairs(_source_items(db, giver))
            since = _verified_at(db, giver.key_id, giver.target_hmac)
            if own and since is not None and since < giver.created_at and source_may_undo(db, giver, arbiter(giver)):
                found.append(giver)
            if shared - own:
                waiting.append(giver)
    return found


def _sign(payload: str, holder: str) -> str:
    if not config.HMAC_SECRET:
        raise RuntimeError("HMAC_SECRET manquante dans les variables d'environnement.")
    return hmac.new(config.HMAC_SECRET.encode(), f"{holder}:{payload}".encode(), hashlib.sha256).hexdigest()[:SIGNATURE_LENGTH]


def undo_url(move: AliasMove, source: str, holder: str = SOURCE) -> str:
    encoded = base64.urlsafe_b64encode(source.strip().encode()).decode().rstrip("=")
    payload = f"{KIND}.{move.id}.{encoded}"
    return f"{config.FRONTEND_URL}/action#t={payload}.{_sign(payload, holder)}"


def _parse(token: str) -> tuple[int, str, str]:
    match = TOKEN_PATTERN.fullmatch((token or "").strip())
    payload = f"{KIND}.{match[1]}.{match[2]}" if match else ""
    holder = next((name for name in (SOURCE, CONTACT) if match and hmac.compare_digest(_sign(payload, name), match[3])), None)
    if holder is None:
        raise HTTPException(status_code=400, detail="ACTION_INVALID")
    try:
        return int(match[1]), base64.urlsafe_b64decode(match[2] + "=" * (-len(match[2]) % 4)).decode(), holder
    except (binascii.Error, UnicodeDecodeError):
        raise HTTPException(status_code=400, detail="ACTION_INVALID")


def _open_move(db: Session, token: str) -> tuple[AliasMove, str, str]:
    number, source, holder = _parse(token)
    move = db.get(AliasMove, number)
    if move is None or move.expires_at <= _now():
        raise HTTPException(status_code=400, detail="ACTION_EXPIRED")
    if move.source_hmac != hash_email(source):
        raise HTTPException(status_code=400, detail="ACTION_INVALID")
    return move, source, holder


def _to_restore(db: Session, move: AliasMove, holder: str):
    alias_ids, domain_ids = _items(db, move) if holder == CONTACT else _source_items(db, move)
    aliases = db.query(Alias).filter(Alias.key_id == move.key_id, Alias.id.in_(alias_ids), Alias.email_hmac.is_distinct_from(move.source_hmac))
    domains = db.query(CustomDomain).filter(CustomDomain.key_id == move.key_id, CustomDomain.id.in_(domain_ids), CustomDomain.catch_all_destination_hmac.is_distinct_from(move.source_hmac))
    return aliases, domains


def _response(source: str, count: int, done: bool) -> dict:
    return {"kind": KIND, "alias_email": "", "sender": None, "done": done, "count": count, "destination": mask_email(source)}


def preview(db: Session, token: str) -> dict:
    move, source, holder = _open_move(db, token)
    aliases, domains = _to_restore(db, move, holder)
    count = aliases.count() + domains.count()
    return _response(source, count, move.undone_at is not None or count == 0)


def _restore_source(db: Session, move: AliasMove, source: str) -> None:
    from app.services.destination_service import _suspension

    record = db.query(DestinationVerification).filter(DestinationVerification.key_id == move.key_id, DestinationVerification.email_hmac == move.source_hmac).first()
    if record is not None and record.verified_at is not None:
        return
    if move.source_verified_at is None or _suspension(db, move.source_hmac) is not None:
        db.rollback()
        raise HTTPException(status_code=409, detail="DESTINATION_NOT_VERIFIED")
    if record is None:
        record = DestinationVerification(key_id=move.key_id, email_hmac=move.source_hmac, sent_in_window=0, created_at=_now())
        db.add(record)
    record.verified_at = move.source_verified_at
    record.token_hash = None
    record.token_expires_at = None
    if not record.email_encrypted:
        record.email_encrypted = seal(db, move.key_id, source, DESTINATION_EMAIL)[0]


def undo(db: Session, token: str) -> tuple[dict, AliasMove | None]:
    from app.services.destination_service import redirect_aliases, redirect_catch_alls

    move, source, holder = _open_move(db, token)
    db.query(Key).filter(Key.id == move.key_id).populate_existing().with_for_update().one()
    db.refresh(move)
    if move.undone_at is not None:
        db.rollback()
        return _response(source, 0, True), None
    aliases, domains = _to_restore(db, move, holder)
    if aliases.first() is None and domains.first() is None:
        db.rollback()
        return _response(source, 0, True), None
    _restore_source(db, move, source)
    db.flush()
    count = redirect_aliases(db, move.key_id, aliases, source, move.source_hmac) + redirect_catch_alls(db, move.key_id, domains, source, move.source_hmac)
    move.undone_at = _now()
    move.key_renewed = False
    db.commit()
    return _response(source, count, True), move


def purge_expired() -> int:
    with SessionLocal() as db:
        removed = db.query(AliasMove).filter(AliasMove.expires_at <= _now()).delete(synchronize_session=False)
        db.commit()
    return removed
