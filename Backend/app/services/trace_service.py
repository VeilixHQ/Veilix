from sqlalchemy.orm import Session

from app.core import dedupe, rate_limit
from app.core.owners import address_owner, route_owner
from app.models.alias import Alias
from app.models.custom_domain import CustomDomain
from app.models.reply_route import ReplyRoute
from app.services import relay_service


def _forget(db: Session, aliases, keys=(), domains=()) -> None:
    alias_ids = [alias.id for alias in aliases]
    addresses = [alias.alias_email for alias in aliases]
    tokens = [row[0] for row in db.query(ReplyRoute.token_hash).filter(ReplyRoute.alias_id.in_(alias_ids))] if alias_ids else []
    relay_service.forget_origins(db, addresses)
    owners = [address_owner(address) for address in addresses] + [route_owner(token) for token in tokens]
    dedupe.forget_messages(owners)
    rate_limit.forget_owners(rate_limit.owners_of(keys, alias_ids, domains) + [owner for owner in owners if owner])


def forget_alias(db: Session, alias: Alias) -> None:
    _forget(db, [alias])


def forget_account(db: Session, key_id: int) -> None:
    aliases = db.query(Alias.id, Alias.alias_email).filter(Alias.key_id == key_id).all()
    domains = [row[0] for row in db.query(CustomDomain.id).filter(CustomDomain.key_id == key_id)]
    _forget(db, aliases, (key_id,), domains)
