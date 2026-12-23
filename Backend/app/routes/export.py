from fastapi import APIRouter, BackgroundTasks, Depends
from sqlalchemy.orm import Session

from app.core.envelope import contact_of
from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.models.beta import BetaFeedback
from app.models.key import Key
from app.plans import get_effective_plan
from app.routes.beta import get_existing_key
from app.services import api_token_service, beta_service, destination_service, domain_service, extension_service, notice_service, pgp_service, recovery_service, reply_service, sender_block_service, site_service
from app.services.alias_service import list_aliases
from app.services.inbound_service import destination_of

router = APIRouter(tags=["Export"])


def _iso(value):
    return value.isoformat() if value else None


@router.get("/account/export", dependencies=[Depends(ip_limit("export", 10, 3600))])
def export(tasks: BackgroundTasks, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    notice_service.access_added(tasks, db, key, "export")
    aliases = []
    for alias in list_aliases(db, key):
        aliases.append({
            "alias": alias.alias_email,
            "destination": destination_of(alias),
            "note": alias.label,
            "sites": site_service.sites_of(db, alias),
            "status": alias.status,
            "created_at": _iso(alias.created_at),
            "forwarded": alias.forwarded_count or 0,
            "blocked": alias.blocked_count or 0,
            "undelivered": alias.undelivered_count or 0,
            "leak_detected_at": _iso(alias.leak_detected_at),
            "correspondents": reply_service.correspondents(db, alias),
            "reply_threads": reply_service.threads(db, alias),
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
            "contact_email": contact_of(key) if key.contact_email else None,
            "terms_version": key.terms_version,
            "terms_accepted_at": _iso(key.terms_accepted_at),
            "subscription_status": key.subscription_status,
            "billing_period_end": _iso(key.billing_period_end),
        },
        "preferences": {"leak_alerts": key.leak_alerts, "weekly_digest": key.weekly_digest, "receive_suspected_spam": key.receive_suspected_spam},
        "mailboxes": [
            {"email": item["email"], "verified": item["verified"], "default": item["is_default"], "aliases": item["aliases"]}
            for item in destination_service.list_destinations(db, key.id)
        ],
        "recovery_methods": [
            {"kind": method.kind, "label": method.label, "created_at": _iso(method.created_at), "last_used_at": _iso(method.last_used_at)}
            for method in recovery_service.list_methods(db, key)
        ],
        "api_tokens": [
            {"name": token.name, "prefix": token.prefix, "created_at": _iso(token.created_at), "expires_at": _iso(token.expires_at), "last_used_on": _iso(token.last_used_on)}
            for token in api_token_service.list_tokens(db, key)
        ],
        "extension_devices": [
            {"name": device.name, "created_at": _iso(device.created_at), "expires_at": _iso(device.expires_at), "last_used_on": _iso(device.last_used_on)}
            for device in extension_service.list_devices(db, key)
        ],
        "pgp": pgp_service.describe(key),
        "aliases": aliases,
        "domains": [
            {
                "domain": domain.domain,
                "verified": domain.verified_at is not None,
                "created_at": _iso(domain.created_at),
                "catch_all": bool(domain.catch_all),
                "catch_all_destination": domain_service.catch_all_destination(domain),
            }
            for domain in domain_service.list_domains(db, key)
        ],
        "billing": {"customer_id": key.stripe_customer_id},
        "beta_feedback": [
            {"submitted_at": _iso(item.submitted_at), "final": bool(item.is_final), "answers": beta_service.answers_of(db, item)}
            for item in db.query(BetaFeedback).filter(BetaFeedback.key_id == key.id).order_by(BetaFeedback.id)
        ],
    }
