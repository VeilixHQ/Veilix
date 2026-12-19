import hashlib
import hmac
import html
import re
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core import config
from app.models.alias import Alias
from app.services import reply_service, sender_block_service

TOKEN_TTL_SECONDS = 30 * 24 * 3600
SIGNATURE_LENGTH = 32
TOKEN_PATTERN = re.compile(rf"(off|block)\.([0-9]{{1,12}})\.(-|[0-9a-f]{{32}})\.(?:e([0-9]{{1,9}})\.)?([0-9]{{1,12}})\.([0-9a-f]{{{SIGNATURE_LENGTH}}})")


def _secret() -> bytes:
    if not config.HMAC_SECRET:
        raise RuntimeError("HMAC_SECRET manquante dans les variables d'environnement.")
    return config.HMAC_SECRET.encode()


def _sign(payload: str) -> str:
    return hmac.new(_secret(), f"action:{payload}".encode(), hashlib.sha256).hexdigest()[:SIGNATURE_LENGTH]


def _now() -> int:
    return int(datetime.now(timezone.utc).timestamp())


def make_token(kind: str, alias_id: int, route_token: str | None = None, now: int | None = None, epoch: int = 0) -> str:
    expires = (now if now is not None else _now()) + TOKEN_TTL_SECONDS
    payload = f"{kind}.{alias_id}.{route_token or '-'}.e{epoch}.{expires}"
    return f"{payload}.{_sign(payload)}"


def _parse_with_epoch(token: str, now: int | None = None) -> tuple[str, int, str | None, int]:
    match = TOKEN_PATTERN.fullmatch((token or "").strip())
    if not match:
        raise HTTPException(status_code=400, detail="ACTION_INVALID")
    kind, alias_id, route_token, epoch, expires, signature = match.groups()
    parts = (kind, alias_id, route_token, expires) if epoch is None else (kind, alias_id, route_token, f"e{epoch}", expires)
    payload = ".".join(parts)
    if not hmac.compare_digest(_sign(payload), signature):
        raise HTTPException(status_code=400, detail="ACTION_INVALID")
    if int(expires) < (now if now is not None else _now()):
        raise HTTPException(status_code=400, detail="ACTION_EXPIRED")
    if kind == "block" and route_token == "-":
        raise HTTPException(status_code=400, detail="ACTION_INVALID")
    return kind, int(alias_id), None if route_token == "-" else route_token, int(epoch or 0)


def _parse(token: str, now: int | None = None) -> tuple[str, int, str | None]:
    return _parse_with_epoch(token, now)[:3]


def _url(token: str) -> str:
    return f"{config.FRONTEND_URL}/action#t={token}"


def add_footer(data: dict, alias: Alias, reply_address: str | None) -> None:
    route_token = reply_service.reply_token(reply_address) if reply_address else None
    epoch = alias.action_epoch or 0
    off = _url(make_token("off", alias.id, epoch=epoch))
    block = _url(make_token("block", alias.id, route_token, epoch=epoch)) if route_token else None
    lines = [f"Reçu par Veilix via {alias.alias_email}."]
    if block:
        lines.append(f"Bloquer cet expéditeur : {block}")
    lines.append(f"Désactiver cet alias : {off}")
    data["text"] = f"{data.get('text', '')}\n\n--\n" + "\n".join(lines)
    if data.get("html"):
        links = []
        if block:
            links.append(f'<a href="{html.escape(block)}">Bloquer cet expéditeur</a>')
        links.append(f'<a href="{html.escape(off)}">Désactiver cet alias</a>')
        data["html"] = (
            f"{data['html']}"
            '<p style="margin-top:24px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b">'
            f"Reçu par Veilix via {html.escape(alias.alias_email)} · " + " · ".join(links) + "</p>"
        )


def strip_links(value: str | None) -> str | None:
    if not value:
        return value
    pattern = re.escape(config.FRONTEND_URL) + r"/action#t=[A-Za-z0-9._-]+"
    return TOKEN_PATTERN.sub("", re.sub(pattern, config.FRONTEND_URL, value))


def _target(db: Session, token: str) -> tuple[str, Alias, str | None]:
    kind, alias_id, route_token, epoch = _parse_with_epoch(token)
    alias = db.get(Alias, alias_id)
    if alias is None:
        raise HTTPException(status_code=404, detail="ALIAS_GONE")
    if epoch != (alias.action_epoch or 0):
        raise HTTPException(status_code=400, detail="ACTION_EXPIRED")
    sender = None
    if kind == "block":
        found = reply_service.find_route(db, route_token)
        if not found or found[0].id != alias.id:
            raise HTTPException(status_code=400, detail="ACTION_INVALID")
        sender = found[1]
    return kind, alias, sender


def _blocked(db: Session, alias: Alias, sender: str | None) -> bool:
    if not sender:
        return False
    return sender_block_service.matching_block(db, alias.id, sender) is not None


def preview(db: Session, token: str) -> dict:
    kind, alias, sender = _target(db, token)
    done = alias.status == "disabled" if kind == "off" else _blocked(db, alias, sender)
    return {"kind": kind, "alias_email": alias.alias_email, "sender": sender, "done": done}


def apply(db: Session, token: str) -> dict:
    kind, alias, sender = _target(db, token)
    if kind == "off":
        if alias.status != "disabled":
            alias.status = "disabled"
            db.commit()
    elif not _blocked(db, alias, sender):
        sender_block_service.add_block(db, alias, sender)
    return {"kind": kind, "alias_email": alias.alias_email, "sender": sender, "done": True}
