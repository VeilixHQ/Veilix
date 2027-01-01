import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import plans
from app.core import config, rate_limit
from app.core.config import HMAC_SECRET
from app.core.encryption import hash_email
from app.core.envelope import CONTACT_EMAIL, seal
from app.core.keys import stored_key_id
from app.models.access_code import AccessCode
from app.models.beta import BetaSignup
from app.models.key import Key
from app.services import pack_service
from app.services.key_service import get_key_by_id

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_GROUPS = 2
CODE_GROUP_LENGTH = 5
CODE_PREFIXES = {"private": "VEILIX-PRIV", "public": "VEILIX-PUB"}
PHASE_ACCESS = {"private": ("pack", "active"), "public": ("pro", "pending_payment")}
PHASE_BADGES = {"private": "pionnier", "public": "eclaireur"}
BETA_TERMS_VERSION = "beta-2027-01-01"
OPEN_TERMS_VERSION = "cgu-2027-01-01"
MAX_CODE_LENGTH = 40

INVALID_CODE = "Code d'accès invalide, expiré ou déjà utilisé."
TOO_MANY_REGISTRATIONS = "Trop d'inscriptions en ce moment. Réessayez dans une heure."
HOUR_SECONDS = 3600
DAY_SECONDS = 24 * HOUR_SECONDS


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def normalize_code(code: str) -> str:
    return "".join(c for c in (code or "").upper() if c.isascii() and c.isalnum())[:MAX_CODE_LENGTH]


def code_hash(code: str) -> str:
    return hmac.new((HMAC_SECRET or "").encode(), normalize_code(code).encode(), hashlib.sha256).hexdigest()


def _random_code(phase: str) -> str:
    groups = ["".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_GROUP_LENGTH)) for _ in range(CODE_GROUPS)]
    return "-".join([CODE_PREFIXES[phase], *groups])


def create_code(db: Session, phase: str, valid_days: int, signup_id: int | None = None) -> str:
    if phase not in CODE_PREFIXES:
        raise ValueError("Phase inconnue")
    now = _now()
    while True:
        code = _random_code(phase)
        digest = code_hash(code)
        if not db.query(AccessCode).filter(AccessCode.code_hash == digest).first():
            break
    db.add(AccessCode(code_hash=digest, phase=phase, status="unused", created_at=now, expires_at=now + timedelta(days=valid_days), signup_id=signup_id))
    db.flush()
    return code


def generate_codes(db: Session, phase: str, count: int, valid_days: int) -> list[str]:
    codes = [create_code(db, phase, valid_days) for _ in range(count)]
    db.commit()
    return codes


def _usable(access: AccessCode | None) -> bool:
    from app.services.beta_service import phase_running

    now = _now()
    if access is None or access.status != "unused" or access.expires_at <= now:
        return False
    return phase_running(access.phase, now)


def check_code(db: Session, code: str) -> AccessCode | None:
    access = db.query(AccessCode).filter(AccessCode.code_hash == code_hash(code)).first()
    return access if _usable(access) else None


def _first_feedback_due(phase: str, now: datetime) -> datetime | None:
    from app.services.beta_service import first_feedback_due

    return first_feedback_due(phase, now)


def _register_admin(db: Session, key_id: str) -> Key:
    now = _now()
    key = Key(
        key_id=stored_key_id(key_id),
        plan="pack",
        status="active",
        credits=0,
        is_admin=True,
        terms_version=BETA_TERMS_VERSION,
        terms_accepted_at=now,
    )
    db.add(key)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Cette clé est déjà enregistrée.")
    db.refresh(key)
    return key


def revoke_removed_admins(db: Session) -> int:
    from app.models.api_token import ApiToken
    from app.services.billing_service import has_access

    removed = db.query(Key).filter(Key.is_admin.is_(True), Key.key_id.notin_(plans.ADMIN_KEYS)).all()
    for key in removed:
        key.is_admin = False
        db.query(ApiToken).filter(ApiToken.key_id == key.id).delete(synchronize_session=False)
        if has_access(key):
            continue
        if key.founder_number is None:
            key.plan = "pro"
        if key.status == "active":
            key.status = "pending_payment"
    db.commit()
    return len(removed)


def ensure_admin_key(db: Session, key_id: str) -> Key | None:
    if stored_key_id(key_id) not in plans.ADMIN_KEYS:
        return None
    try:
        return _register_admin(db, key_id)
    except HTTPException:
        return get_key_by_id(db, key_id)


def register_with_code(db: Session, key_id: str, code: str, contact_email: str | None, accept_terms: bool) -> Key:
    if not accept_terms:
        raise HTTPException(status_code=400, detail="Les conditions de participation doivent être acceptées.")
    if get_key_by_id(db, key_id):
        raise HTTPException(status_code=409, detail="Cette clé est déjà enregistrée.")
    if stored_key_id(key_id) in plans.ADMIN_KEYS:
        return _register_admin(db, key_id)

    access = (
        db.query(AccessCode)
        .filter(AccessCode.code_hash == code_hash(code))
        .with_for_update()
        .first()
    )
    if not _usable(access):
        db.rollback()
        raise HTTPException(status_code=403, detail=INVALID_CODE)

    signup = db.query(BetaSignup).filter(BetaSignup.id == access.signup_id).first() if access.signup_id else None
    if signup:
        from app.services.beta_service import address_of

        contact = address_of(db, signup)
    elif contact_email and contact_email.strip():
        contact = contact_email.strip()
    else:
        db.rollback()
        raise HTTPException(status_code=400, detail="L'adresse de contact est obligatoire.")
    contact_hmac = hash_email(contact)

    plan, status = PHASE_ACCESS[access.phase]
    now = _now()
    key = Key(
        key_id=stored_key_id(key_id),
        contact_email=None,
        contact_email_hmac=contact_hmac,
        terms_version=BETA_TERMS_VERSION,
        terms_accepted_at=now,
        plan=plan,
        status=status,
        credits=0,
        is_admin=False,
        feedback_due_at=_first_feedback_due(access.phase, now),
    )
    db.add(key)
    try:
        db.flush()
        key.contact_email = seal(db, key.id, contact, CONTACT_EMAIL)[0]
        if key.plan == "pack" and pack_service.assign_founder_number(db, key) is None:
            key.plan = "pro"
        access.status = "used"
        access.used_at = now
        access.key_id = key.id
        if signup:
            signup.status = "registered"
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Inscription impossible : clé ou code déjà utilisés.")
    db.refresh(key)
    return key


def reserve_registration(network: str) -> list:
    limit = config.REGISTER_GLOBAL_PER_HOUR
    places = [rate_limit.reserve("register-first", network, 1, DAY_SECONDS)]
    try:
        if places[0] is not None:
            places.append(rate_limit.reserve("register-block", rate_limit.block_of(network), max(limit // 4, 1), HOUR_SECONDS))
        if places[-1] is None:
            places.append(rate_limit.reserve_or_refuse("register-again", "all", max(limit // 2, 1), HOUR_SECONDS, TOO_MANY_REGISTRATIONS))
        places.append(rate_limit.reserve_or_refuse("register-global", "all", limit, HOUR_SECONDS, TOO_MANY_REGISTRATIONS))
    except HTTPException:
        rate_limit.release(places)
        raise
    return places


def register_open(db: Session, key_id: str, contact_email: str | None, accept_terms: bool) -> Key:
    if not accept_terms:
        raise HTTPException(status_code=400, detail="Les conditions d'utilisation doivent être acceptées.")
    if get_key_by_id(db, key_id):
        raise HTTPException(status_code=409, detail="Cette clé est déjà enregistrée.")
    if stored_key_id(key_id) in plans.ADMIN_KEYS:
        return _register_admin(db, key_id)
    contact = (contact_email or "").strip() or None
    contact_hmac = hash_email(contact) if contact else None
    key = Key(
        key_id=stored_key_id(key_id),
        contact_email=None,
        contact_email_hmac=contact_hmac,
        terms_version=OPEN_TERMS_VERSION,
        terms_accepted_at=_now(),
        plan="pro",
        status="pending_payment",
        credits=0,
        is_admin=False,
    )
    db.add(key)
    try:
        db.flush()
        if contact:
            key.contact_email = seal(db, key.id, contact, CONTACT_EMAIL)[0]
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Inscription impossible : clé déjà utilisée.")
    db.refresh(key)
    return key


def revoke_code(db: Session, code: str | None = None, code_id: int | None = None) -> AccessCode | None:
    query = db.query(AccessCode)
    access = query.filter(AccessCode.id == code_id).first() if code_id is not None else query.filter(AccessCode.code_hash == code_hash(code or "")).first()
    if not access:
        return None
    access.status = "revoked"
    if access.key_id is not None:
        key = db.query(Key).filter(Key.id == access.key_id).first()
        if key:
            key.status = "suspended"
            key.suspension_reason = "fraud"
    db.commit()
    return access


def badges_for(db: Session, key: Key) -> list[dict]:
    badges = []
    access = db.query(AccessCode).filter(AccessCode.key_id == key.id, AccessCode.status == "used").first()
    if access:
        badges.append({"id": PHASE_BADGES[access.phase], "number": None})
    else:
        from app.services.launch_service import in_public_beta_window

        if in_public_beta_window(key.created_at):
            badges.append({"id": PHASE_BADGES["public"], "number": None})
    if key.founder_number:
        badges.append({"id": "fondateur", "number": key.founder_number})
    return badges
