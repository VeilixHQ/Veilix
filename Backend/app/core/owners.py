import hashlib
import hmac

from app.core import config

REPLY_PREFIX = "reply+"
OWNER_LENGTH = 40


def owner_hash(kind: str, value) -> str | None:
    if not config.HMAC_SECRET:
        return None
    material = f"owner:{kind}:{value}"
    return hmac.new(config.HMAC_SECRET.encode(), material.encode(), hashlib.sha256).hexdigest()[:OWNER_LENGTH]


def route_owner(token_hash: str) -> str | None:
    return owner_hash("route", token_hash)


def domain_label(domain: str) -> str:
    return f"domaine@{domain.strip().lower()}"


def address_owner(address: str | None) -> str | None:
    address = (address or "").strip().lower()
    local, at, domain = address.rpartition("@")
    if not local or not at or not domain:
        return None
    if domain == (config.REPLY_DOMAIN or "").lower() and local.startswith(REPLY_PREFIX):
        return route_owner(hashlib.sha256(local[len(REPLY_PREFIX):].encode()).hexdigest())
    return owner_hash("address", address)
