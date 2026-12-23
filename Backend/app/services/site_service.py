import ipaddress
import json
import re

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.envelope import ALIAS_SITES, seal, unseal
from app.models.alias import Alias
from app.services.sender_auth import organizational_domain

MAX_SITES = 10
HOSTNAME = re.compile(r"[a-z0-9_-]+(\.[a-z0-9_-]+)+")


def normalize(host: str | None) -> str | None:
    name = (host or "").strip().lower().rstrip(".")
    try:
        ipaddress.ip_address(name)
        return None
    except ValueError:
        pass
    try:
        name = name.encode("idna").decode()
    except UnicodeError:
        return None
    return organizational_domain(name) if HOSTNAME.fullmatch(name) else None


def sealed(db: Session, owner_id: int, sites: list[str]) -> str | None:
    return seal(db, owner_id, json.dumps(sites), ALIAS_SITES)[0] if sites else None


def sites_of(db: Session, alias: Alias) -> list[str]:
    stored = unseal(db, alias.key_id, alias.sites, context=ALIAS_SITES)
    return json.loads(stored) if stored else []


def replace(db: Session, alias: Alias, hosts: list[str]) -> Alias:
    sites = [normalize(host) for host in hosts]
    if None in sites:
        db.rollback()
        raise HTTPException(status_code=422, detail="SITE_INVALID")
    alias.sites = sealed(db, alias.key_id, list(dict.fromkeys(sites)))
    db.commit()
    db.refresh(alias)
    return alias
