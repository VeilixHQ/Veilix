import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import dns.exception
import dns.resolver
import idna
from fastapi import HTTPException
from sqlalchemy import inspect, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, object_session

from app.core import config
from app.core.encryption import hash_email
from app.core.envelope import CATCH_ALL_DESTINATION, contact_of, seal, seal_service, unseal, unseal_service_for
from app.models.alias import Alias
from app.models.alias_move import AliasMove
from app.models.custom_domain import CustomDomain
from app.models.key import Key
from app.plans import get_effective_plan, has_pack_features
from app.services import dkim_service, email_service, move_service, trace_service
from app.services.key_service import lock_account

logger = logging.getLogger("veilix.domains")

MAX_DOMAINS_PER_KEY = 3
VERIFICATION_PREFIX = "veilix-verification="
VERIFICATION_HOST = "_veilix"
LOOKUP_LIFETIME_SECONDS = 4.0
_LABEL = re.compile(r"(?!-)[a-z0-9-]{1,63}(?<!-)")
_LOCAL_PART = re.compile(r"[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?")
RESERVED_LOCAL_PARTS = {"postmaster", "abuse"}
DNS_FAILURES_BEFORE_UNVERIFY = 3
REVERIFY_AFTER = timedelta(hours=24)
REVERIFY_BATCH = 50
UNVERIFIED_CLAIM_LIFETIME = timedelta(days=14)
DKIM_PURPOSE = "dkim"
DKIM_HOST = "_domainkey"


def _utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def mx_hosts() -> list[str]:
    return [config.CUSTOM_DOMAINS_MX_HOST]


def normalize_domain(raw: str) -> str:
    value = (raw or "").strip().lower().rstrip(".")
    value = value.removeprefix("http://").removeprefix("https://").split("/")[0]
    try:
        value = idna.encode(value, uts46=True).decode("ascii")
    except UnicodeError:
        raise HTTPException(status_code=400, detail="INVALID_DOMAIN")
    labels = value.split(".")
    if len(value) > 253 or len(labels) < 2 or not all(_LABEL.fullmatch(label) for label in labels) or labels[-1].isdigit():
        raise HTTPException(status_code=400, detail="INVALID_DOMAIN")
    return value


def is_internal_domain(domain: str) -> bool:
    zone = config.CUSTOM_DOMAINS_TEST_ZONE
    if zone and domain.endswith(f".{zone}") and domain not in config.INTERNAL_DOMAINS:
        return False
    return any(domain == internal or domain.endswith(f".{internal}") for internal in (*config.INTERNAL_DOMAINS, config.BRAND_DOMAIN) if internal)


def pack_active(key: Key) -> bool:
    return has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin))


def _require_pack(key: Key) -> None:
    if not has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin)):
        raise HTTPException(status_code=403, detail="PACK_REQUIRED")


def _require_enabled() -> None:
    if not config.CUSTOM_DOMAINS_ENABLED:
        raise HTTPException(status_code=503, detail="CUSTOM_DOMAINS_UNAVAILABLE")


def ensure_dkim(db: Session, domain: CustomDomain) -> bool:
    if domain.dkim_private_key:
        return False
    if inspect(domain).persistent:
        db.refresh(domain, with_for_update=True)
        if domain.dkim_private_key:
            return False
    private_key, public_key = dkim_service.generate_key()
    domain.dkim_selector = dkim_service.SELECTOR
    domain.dkim_private_key = seal_service(db, DKIM_PURPOSE, private_key)
    domain.dkim_public_key = public_key
    return True


def _dkim_name(domain: CustomDomain) -> str:
    return f"{domain.dkim_selector}.{DKIM_HOST}.{domain.domain}"


def required_records(domain: CustomDomain) -> list[dict]:
    records = [
        {"type": "TXT", "name": f"{VERIFICATION_HOST}.{domain.domain}", "value": f"{VERIFICATION_PREFIX}{domain.verification_token}", "purpose": "ownership"},
    ]
    records += [{"type": "MX", "name": domain.domain, "value": host, "priority": 10, "purpose": "receiving"} for host in mx_hosts()]
    if domain.dkim_public_key:
        records.append({"type": "TXT", "name": _dkim_name(domain), "value": dkim_service.dns_record(domain.dkim_public_key), "purpose": "sending"})
    return records


def _resolve(name: str, kind: str) -> list[str] | None:
    try:
        answers = dns.resolver.resolve(name, kind, lifetime=LOOKUP_LIFETIME_SECONDS)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return []
    except dns.exception.DNSException:
        return None
    if kind == "TXT":
        return ["".join(part.decode("utf-8", "replace") for part in rdata.strings) for rdata in answers]
    if kind == "MX":
        return [str(rdata.exchange).rstrip(".").lower() for rdata in answers]
    return [str(rdata) for rdata in answers]


def _detached(db: Session, domain: CustomDomain) -> SimpleNamespace:
    copy = SimpleNamespace(
        domain=domain.domain,
        verification_token=domain.verification_token,
        dkim_selector=domain.dkim_selector,
        dkim_public_key=domain.dkim_public_key,
    )
    db.commit()
    return copy


def dns_status(domain: CustomDomain) -> dict:
    txt = _resolve(f"{VERIFICATION_HOST}.{domain.domain}", "TXT")
    if txt is None:
        return {"ownership": False, "receiving": False, "sending": False, "lookup_failed": True}
    mx = _resolve(domain.domain, "MX")
    expected = f"{VERIFICATION_PREFIX}{domain.verification_token}"
    ownership = bool(txt) and any(value.strip() == expected for value in txt)
    receiving = bool(mx) and all(host in set(mx) for host in mx_hosts()) and set(mx) <= set(mx_hosts())
    dkim = _resolve(_dkim_name(domain), "TXT") if domain.dkim_public_key else []
    sending = bool(dkim) and domain.dkim_public_key in dkim_service.published_keys(dkim)
    return {"ownership": ownership, "receiving": receiving, "sending": sending, "lookup_failed": txt is None or mx is None or dkim is None}


def list_domains(db: Session, key: Key) -> list[CustomDomain]:
    domains = db.query(CustomDomain).filter(CustomDomain.key_id == key.id).order_by(CustomDomain.created_at).all()
    if any([ensure_dkim(db, domain) for domain in domains]):
        db.commit()
    return domains


def get_domain(db: Session, key: Key, domain_id: int) -> CustomDomain:
    domain = db.query(CustomDomain).filter(CustomDomain.id == domain_id, CustomDomain.key_id == key.id).first()
    if not domain:
        raise HTTPException(status_code=404, detail="Domaine introuvable")
    return domain


def add_domain(db: Session, key: Key, raw: str) -> CustomDomain:
    _require_pack(key)
    _require_enabled()
    name = normalize_domain(raw)
    if is_internal_domain(name):
        raise HTTPException(status_code=400, detail="INVALID_DOMAIN")
    lock_account(db, key.id)
    if db.query(CustomDomain).filter(CustomDomain.key_id == key.id).count() >= MAX_DOMAINS_PER_KEY:
        raise HTTPException(status_code=403, detail="DOMAIN_LIMIT")
    if _verified_elsewhere(db, name, key.id) or db.query(CustomDomain.id).filter(CustomDomain.key_id == key.id, CustomDomain.domain == name).first():
        raise HTTPException(status_code=409, detail="DOMAIN_TAKEN")
    domain = CustomDomain(key_id=key.id, domain=name, verification_token=secrets.token_hex(16))
    ensure_dkim(db, domain)
    db.add(domain)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="DOMAIN_TAKEN")
    db.refresh(domain)
    return domain


def _verified_elsewhere(db: Session, name: str, key_id: int) -> bool:
    query = db.query(CustomDomain.id).filter(CustomDomain.domain == name, CustomDomain.verified_at.isnot(None), CustomDomain.key_id != key_id)
    return query.first() is not None


def verify_domain(db: Session, key: Key, domain_id: int) -> tuple[CustomDomain, dict]:
    _require_pack(key)
    _require_enabled()
    domain = get_domain(db, key, domain_id)
    ensure_dkim(db, domain)
    status = dns_status(_detached(db, domain))
    lock_account(db, key.id)
    domain = get_domain(db, key, domain_id)
    if domain.verified_at is None and _complete(status) and _verified_elsewhere(db, domain.domain, key.id):
        raise HTTPException(status_code=409, detail="DOMAIN_TAKEN")
    was_verified = domain.verified_at is not None
    _apply_status(domain, status, _utc_now())
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="DOMAIN_TAKEN")
    db.refresh(domain)
    if not was_verified and domain.verified_at is not None:
        _release_previous_claims(db, domain)
    return domain, status


def _release_previous_claims(db: Session, domain: CustomDomain) -> None:
    previous = db.query(CustomDomain.id).filter(
        CustomDomain.domain == domain.domain,
        CustomDomain.id != domain.id,
        CustomDomain.key_id != domain.key_id,
        CustomDomain.verified_at.is_(None),
    )
    aliases = db.query(Alias.id, Alias.alias_email).filter(Alias.domain_id.in_(previous.scalar_subquery())).all()
    if aliases:
        trace_service.forget_aliases(db, aliases)
    released = db.query(Alias).filter(Alias.id.in_([alias.id for alias in aliases])).delete(synchronize_session=False)
    db.commit()
    if released:
        logger.info("Adresses d'une ancienne réclamation libérées : %d.", released)


def _complete(status: dict) -> bool:
    return status["ownership"] and status["receiving"] and status.get("sending", True)


def _apply_status(domain: CustomDomain, status: dict, now: datetime) -> str | None:
    domain.last_checked_at = now
    if status["lookup_failed"]:
        return None
    if _complete(status):
        domain.dns_failures = 0
        if domain.verified_at is None:
            domain.verified_at = now
        return None
    if domain.verified_at is None:
        return None
    domain.dns_failures = (domain.dns_failures or 0) + 1
    if domain.dns_failures >= DNS_FAILURES_BEFORE_UNVERIFY:
        domain.verified_at = None
        domain.dns_failures = 0
        logger.warning("Domaine personnalisé dévérifié : enregistrements DNS absents lors de trois contrôles consécutifs.")
        return "unverified"
    return "warning" if domain.dns_failures == 1 else None


def _dns_problems(status: dict) -> list[str]:
    return [problem for problem in ("ownership", "receiving", "sending") if not status.get(problem, True)]


def _alert_owner(db: Session, domain: CustomDomain, event: str, status: dict) -> None:
    owner = db.get(Key, domain.key_id)
    if owner is None or not owner.contact_email or not pack_active(owner):
        return
    settings_url = f"{config.FRONTEND_URL}/settings?onglet=boites"
    try:
        recipient = contact_of(owner)
        if not recipient:
            return
        if event == "warning":
            email_service.send_domain_dns_warning(recipient, domain.domain, _dns_problems(status), settings_url)
        else:
            email_service.send_domain_unverified(recipient, domain.domain, settings_url)
    except Exception as exc:
        logger.error("Alerte DNS du domaine personnalisé non envoyée : %s", type(exc).__name__)


def reverify_domains(db: Session, now: datetime | None = None) -> int:
    if not config.CUSTOM_DOMAINS_ENABLED:
        return 0
    now = now or _utc_now()
    due = (
        db.query(CustomDomain)
        .filter(
            CustomDomain.verified_at.isnot(None),
            or_(CustomDomain.last_checked_at.is_(None), CustomDomain.last_checked_at <= now - REVERIFY_AFTER),
        )
        .order_by(CustomDomain.last_checked_at.asc().nullsfirst())
        .limit(REVERIFY_BATCH)
        .all()
    )
    for domain in due:
        status = dns_status(_detached(db, domain))
        event = _apply_status(domain, status, now)
        db.commit()
        if event:
            _alert_owner(db, domain, event, status)
    _purge_stale_claims(db, now)
    return len(due)


def _purge_stale_claims(db: Session, now: datetime) -> None:
    in_use = db.query(Alias.id).filter(Alias.domain_id == CustomDomain.id).exists()
    (
        db.query(CustomDomain)
        .filter(CustomDomain.verified_at.is_(None), CustomDomain.created_at <= now - UNVERIFIED_CLAIM_LIFETIME, ~in_use)
        .delete(synchronize_session=False)
    )
    db.commit()


def configure_catch_all(db: Session, key: Key, domain_id: int, enabled: bool, destination: str | None) -> tuple[CustomDomain, AliasMove | None, str | None]:
    _require_pack(key)
    domain = get_domain(db, key, domain_id)
    if not enabled:
        domain.catch_all = False
        db.commit()
        return domain, None, None
    _require_enabled()
    if domain.verified_at is None:
        raise HTTPException(status_code=409, detail="DOMAIN_NOT_VERIFIED")
    if not destination:
        raise HTTPException(status_code=400, detail="CATCH_ALL_DESTINATION_REQUIRED")
    clean = destination.strip()
    email_hmac = hash_email(clean)
    known = db.query(Alias.id).filter(Alias.key_id == key.id, Alias.email_hmac == email_hmac).first()
    if not known:
        raise HTTPException(status_code=400, detail="CATCH_ALL_DESTINATION_UNKNOWN")
    lock_account(db, key.id)
    db.refresh(domain)
    previous, move = catch_all_destination(domain), None
    if previous and domain.catch_all_destination_hmac != email_hmac:
        move = move_service.remember(db, key.id, domain.catch_all_destination_hmac, email_hmac, [], [domain.id])
    encrypted, version = seal(db, key.id, clean, CATCH_ALL_DESTINATION)
    domain.catch_all = True
    domain.catch_all_destination = encrypted
    domain.catch_all_destination_hmac = email_hmac
    domain.catch_all_key_version = version
    db.commit()
    db.refresh(domain)
    return domain, move, previous


def catch_all_destination(domain: CustomDomain) -> str | None:
    if not domain.catch_all_destination:
        return None
    return unseal(object_session(domain), domain.key_id, domain.catch_all_destination, domain.catch_all_key_version or 1, context=CATCH_ALL_DESTINATION)


def remove_domain(db: Session, key: Key, domain_id: int) -> None:
    domain = get_domain(db, key, domain_id)
    if db.query(Alias.id).filter(Alias.domain_id == domain.id).first():
        raise HTTPException(status_code=409, detail="DOMAIN_IN_USE")
    trace_service.forget_domain(domain)
    db.delete(domain)
    db.commit()


def verified_domain_for(db: Session, key: Key, domain_id: int) -> CustomDomain:
    _require_pack(key)
    _require_enabled()
    domain = get_domain(db, key, domain_id)
    if domain.verified_at is None:
        raise HTTPException(status_code=409, detail="DOMAIN_NOT_VERIFIED")
    return domain


def find_verified(db: Session, name: str) -> CustomDomain | None:
    return db.query(CustomDomain).filter(CustomDomain.domain == name, CustomDomain.verified_at.isnot(None)).first()


def is_verified_domain(db: Session, domain_id: int) -> bool:
    return db.query(CustomDomain.id).filter(CustomDomain.id == domain_id, CustomDomain.verified_at.isnot(None)).first() is not None


def is_customer_domain(db: Session, name: str) -> bool:
    return db.query(CustomDomain.id).filter(CustomDomain.domain == name, CustomDomain.verified_at.isnot(None)).first() is not None


def normalize_local_part(raw: str) -> str:
    value = (raw or "").strip().lower()
    if not _LOCAL_PART.fullmatch(value) or ".." in value or value in RESERVED_LOCAL_PARTS:
        raise HTTPException(status_code=400, detail="INVALID_LOCAL_PART")
    return value


def signer_for(db: Session, alias: Alias) -> dkim_service.Signer | None:
    if not alias.domain_id:
        return None
    domain = db.get(CustomDomain, alias.domain_id)
    if domain is None or domain.verified_at is None or not domain.dkim_private_key:
        return None
    private_key = unseal_service_for(db, DKIM_PURPOSE, domain.dkim_private_key, lambda value: dkim_service.public_value(value) == domain.dkim_public_key)
    return dkim_service.Signer(domain.domain, domain.dkim_selector, private_key, domain.key_id)
