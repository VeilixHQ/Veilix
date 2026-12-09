from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.models.key import Key
from app.plans import get_effective_plan
from app.routes.beta import get_existing_key
from app.services import destination_service, pgp_service, recovery_service, sender_block_service
from app.services.alias_service import list_aliases
from app.services.inbound_service import destination_of

router = APIRouter(tags=["Export"])


def _iso(value):
    return value.isoformat() if value else None


@router.get("/account/export", dependencies=[Depends(ip_limit("export", 10, 3600))])
def export(key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    aliases = []
    for alias in list_aliases(db, key):
        aliases.append({
            "alias": alias.alias_email,
            "destination": destination_of(alias),
            "note": alias.label,
            "status": alias.status,
            "created_at": _iso(alias.created_at),
            "forwarded": alias.forwarded_count or 0,
            "blocked": alias.blocked_count or 0,
            "blocked_senders": [
                {"sender": sender_block_service.pattern_of(block), "blocked": block.blocked_count or 0, "created_at": _iso(block.created_at)}
                for block in sender_block_service.list_blocks(db, alias)
            ],
        })
    return {
        "format": "veilix-export-1",
        "account": {
            "plan": get_effective_plan(key.key_id, key.plan, key.is_admin),
            "status": key.status,
            "created_at": _iso(key.created_at),
            "subscription_status": key.subscription_status,
            "billing_period_end": _iso(key.billing_period_end),
        },
        "preferences": {"leak_alerts": key.leak_alerts, "weekly_digest": key.weekly_digest},
        "mailboxes": [
            {"email": item["email"], "verified": item["verified"], "default": item["is_default"], "aliases": item["aliases"]}
            for item in destination_service.list_destinations(db, key.id)
        ],
        "recovery_methods": [
            {"kind": method.kind, "label": method.label, "created_at": _iso(method.created_at), "last_used_at": _iso(method.last_used_at)}
            for method in recovery_service.list_methods(db, key)
        ],
        "pgp": pgp_service.describe(key),
        "aliases": aliases,
    }
