import ipaddress
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.models.alias import Alias
from app.services import domain_service, inbound_service, reply_service, stalwart_service
from app.services.email_service import SUPPORT_EMAIL
from app.services.inbound_service import ROLE_LOCAL_PARTS, normalize_address

ROLE_MESSAGES_PER_DAY = 50
ROLE_MESSAGES_PER_CLIENT_DAY = 10
ROLE_MESSAGES_PER_NETWORK_DAY = 20
ROLE_NETWORK_PREFIX = 48
DAY_SECONDS = 24 * 3600


@dataclass(frozen=True)
class Decision:
    accept: bool
    status: int = 250
    enhanced: str = "2.1.5"
    message: str = "OK"


ACCEPT = Decision(True)
UNKNOWN = Decision(False, 550, "5.1.1", "Recipient address unknown")
RELAY_DENIED = Decision(False, 550, "5.7.1", "Relay access denied")
ROLE_CONTACT = Decision(False, 550, "5.1.1", f"Please write to {SUPPORT_EMAIL}")
ROLE_BUSY = Decision(False, 452, "4.2.1", f"Too many messages today, please write to {SUPPORT_EMAIL}")
INVALID = Decision(False, 550, "5.1.3", "Invalid recipient address")


def _known_alias(db: Session, address: str) -> bool:
    return db.query(Alias.id).filter(Alias.alias_email == address).first() is not None


def _wide_network(client: str) -> str | None:
    return str(ipaddress.ip_network(client, strict=False).supernet(new_prefix=ROLE_NETWORK_PREFIX)) if ":" in client else None


def _role(address: str, client: str) -> Decision:
    if not config.ROLE_MAILBOX:
        return ROLE_CONTACT
    network = _wide_network(client)
    own = rate_limit.reserve("role-client", client, ROLE_MESSAGES_PER_CLIENT_DAY, DAY_SECONDS) if client else None
    if client and own is None:
        return ROLE_BUSY
    wide = rate_limit.reserve("role-network", network, ROLE_MESSAGES_PER_NETWORK_DAY, DAY_SECONDS) if network else None
    if (network and wide is None) or rate_limit.reserve("role-mailbox", address, ROLE_MESSAGES_PER_DAY, DAY_SECONDS) is None:
        rate_limit.release([own, wide])
        return ROLE_BUSY
    return ACCEPT


def _own_domain(db: Session, local: str, address: str, client: str) -> Decision:
    if local in ROLE_LOCAL_PARTS:
        return _role(address, client)
    if stalwart_service.bounce_token(address) is not None or reply_service.reply_token(address) is not None:
        return ACCEPT
    return ACCEPT if _known_alias(db, address) else UNKNOWN


def _customer_domain(db: Session, local: str, address: str, name: str) -> Decision:
    verified = domain_service.find_verified(db, name)
    if verified is None:
        return RELAY_DENIED
    if db.query(Alias.id).filter(Alias.alias_email == address, Alias.domain_id == verified.id).first() is not None:
        return ACCEPT
    return ACCEPT if inbound_service.catch_all_domain(db, address) is not None else UNKNOWN


def decide(db: Session, raw: str, client: str = "") -> Decision:
    address = normalize_address(raw)
    local, at, name = address.rpartition("@")
    if not at or not local or not name:
        return INVALID
    if name in config.INTERNAL_DOMAINS:
        return _own_domain(db, local, address, client)
    if not config.CUSTOM_DOMAINS_ENABLED:
        return RELAY_DENIED
    return _customer_domain(db, local, address, name)
