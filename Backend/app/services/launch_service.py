import hashlib
import hmac
import logging
import re
from datetime import datetime, timedelta

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.encryption import hash_email
from app.core.envelope import LAUNCH_SIGNUP_EMAIL, seal_service
from app.models.launch import LaunchSignup
from app.services import email_service
from app.services.beta_service import address_of, now_utc, readable, seat_identity

logger = logging.getLogger("veilix.launch")

BATCH_SIZE = 300
LEAVE_TOKEN_PATTERN = re.compile(r"([0-9]{1,12})\.[0-9a-f]{32}")
CONFIRM_TTL = timedelta(days=7)
WATCH_FROM = timedelta(hours=12)
WATCH_UNTIL = timedelta(days=30)
HOUR_SECONDS = 3600
DAY_SECONDS = 24 * HOUR_SECONDS


def opens_at() -> datetime | None:
    dates = [value for value in (config.PUBLIC_BETA_AT, config.LAUNCH_AT) if value is not None]
    return min(dates) if dates else None


def signup_open(now: datetime) -> bool:
    from app.services import billing_service

    start = opens_at()
    return start is not None and now >= start and billing_service.sales_open()


def stage(now: datetime) -> str:
    if not signup_open(now):
        return "closed"
    if config.LAUNCH_AT is not None and now >= config.LAUNCH_AT:
        return "launched"
    return "public_beta"


def in_public_beta_window(moment: datetime | None) -> bool:
    if moment is None or config.PUBLIC_BETA_AT is None:
        return False
    if config.LAUNCH_AT is not None and config.PUBLIC_BETA_AT >= config.LAUNCH_AT:
        return False
    return moment >= config.PUBLIC_BETA_AT and (config.LAUNCH_AT is None or moment < config.LAUNCH_AT)


def is_open(now: datetime) -> bool:
    return not signup_open(now)


def watch_opening(db: Session, now: datetime) -> int:
    from app.services import billing_service

    start = opens_at()
    if start is None or not start - WATCH_FROM <= now < start + WATCH_UNTIL or billing_service.sales_open():
        return 0
    day = now.date().isoformat()
    if rate_limit.count("opening-blocked", day, DAY_SECONDS):
        return 0
    try:
        email_service.send_opening_blocked_to_support(start, now >= start)
    except Exception as exc:
        logger.error("Alerte d'ouverture bloquée non envoyée : %s", type(exc).__name__)
        return 0
    rate_limit.record("opening-blocked", day, DAY_SECONDS)
    return 1


def watch_registrations(now: datetime) -> int:
    limit = config.REGISTER_GLOBAL_PER_HOUR
    taken = rate_limit.count("register-global", "all", HOUR_SECONDS)
    day = now.date().isoformat()
    if taken < max(limit // 2, 1) or rate_limit.count("registrations-busy", day, DAY_SECONDS):
        return 0
    try:
        email_service.send_registrations_busy_to_support(taken, limit)
    except Exception as exc:
        logger.error("Alerte de plafond d'inscriptions non envoyée : %s", type(exc).__name__)
        return 0
    rate_limit.record("registrations-busy", day, DAY_SECONDS)
    return 1


def signed_token(purpose: str, record) -> str:
    digest = hmac.new((config.HMAC_SECRET or "").encode(), f"{purpose}:{record.id}:{record.email_hmac}".encode(), hashlib.sha256).hexdigest()
    return f"{record.id}.{digest[:32]}"


def leave_token(record: LaunchSignup) -> str:
    return signed_token("launch-leave", record)


def confirm_token(record: LaunchSignup) -> str:
    return signed_token("launch-confirm", record)


def confirm_url(record: LaunchSignup) -> str:
    return f"{config.FRONTEND_URL}/beta#inscription={confirm_token(record)}"


def record_for(db: Session, token: str, expected, model=LaunchSignup):
    match = LEAVE_TOKEN_PATTERN.fullmatch(token or "")
    if not match:
        return None
    record = db.get(model, int(match.group(1)))
    if not record or not hmac.compare_digest(expected(record), token):
        return None
    return record


def _expired(record: LaunchSignup, now: datetime) -> bool:
    return record.confirmed_at is None and record.created_at <= now - CONFIRM_TTL


def purge_unconfirmed(db: Session, now: datetime) -> None:
    db.query(LaunchSignup).filter(LaunchSignup.confirmed_at.is_(None), LaunchSignup.created_at <= now - CONFIRM_TTL).delete(synchronize_session=False)
    db.commit()


def leave_url(record: LaunchSignup) -> str:
    return f"{config.FRONTEND_URL}/beta#retrait={leave_token(record)}"


def one_click_url(record: LaunchSignup) -> str | None:
    if not config.API_HOST:
        return None
    return f"https://{config.API_HOST}/launch/leave/{leave_token(record)}"


def count(db: Session) -> int:
    return db.query(LaunchSignup).filter(LaunchSignup.confirmed_at.isnot(None)).count()


def _send_waitlist_confirmation(address: str, day: datetime | None, leave_link: str, one_click: str | None = None) -> None:
    try:
        email_service.send_launch_waitlist(address, day, leave_link, one_click)
    except Exception as exc:
        logger.error("Envoi de la confirmation de liste d'attente impossible : %s", type(exc).__name__)


def _send_confirm_request(address: str, link: str) -> None:
    try:
        email_service.send_launch_confirm(address, link)
    except Exception as exc:
        logger.error("Envoi de la demande de confirmation de liste d'attente impossible : %s", type(exc).__name__)


def signup(db: Session, email: str, consent: bool, tasks: BackgroundTasks) -> bool:
    if not consent:
        raise HTTPException(status_code=400, detail="Votre accord est nécessaire pour être prévenu du lancement.")
    now = now_utc()
    if not is_open(now):
        raise HTTPException(status_code=409, detail="Veilix est ouvert : la liste d'attente est close.")
    address = email.strip()
    digest = hash_email(seat_identity(address))
    purge_unconfirmed(db, now)
    if db.query(LaunchSignup).filter(LaunchSignup.email_hmac == digest).first():
        return False
    record = LaunchSignup(email=seal_service(db, LAUNCH_SIGNUP_EMAIL, address), email_hmac=digest, consent_at=now, created_at=now, confirmed_at=None)
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    db.refresh(record)
    tasks.add_task(_send_confirm_request, address, confirm_url(record))
    return True


def confirm(db: Session, token: str, tasks: BackgroundTasks) -> bool:
    record = record_for(db, token, confirm_token)
    if not record:
        return False
    if record.confirmed_at is not None:
        return True
    now = now_utc()
    if _expired(record, now):
        return False
    record.confirmed_at = now
    record.consent_at = now
    db.commit()
    address = address_of(db, record, LAUNCH_SIGNUP_EMAIL)
    tasks.add_task(_send_waitlist_confirmation, address, opens_at(), leave_url(record), one_click_url(record))
    return True


def leave(db: Session, token: str) -> bool:
    record = record_for(db, token, leave_token)
    if not record:
        return False
    db.delete(record)
    db.commit()
    return True


def notify_launch(db: Session, now: datetime) -> int:
    if not config.LAUNCH_NOTIFY_ENABLED or not signup_open(now):
        return 0
    purge_unconfirmed(db, now)
    sent = 0
    tried = 0
    for (number,) in db.query(LaunchSignup.id).filter(LaunchSignup.confirmed_at.isnot(None)).order_by(LaunchSignup.id).all():
        if tried >= BATCH_SIZE:
            break
        record = db.get(LaunchSignup, number)
        if record is None:
            continue
        address = readable(db, record.id, lambda: address_of(db, record, LAUNCH_SIGNUP_EMAIL))
        if address is None:
            continue
        tried += 1
        try:
            email_service.send_launch_open(address, f"{config.FRONTEND_URL}/pricing", stage(now) == "public_beta")
        except Exception as exc:
            logger.error("Envoi de l'e-mail d'ouverture impossible : %s", type(exc).__name__)
            continue
        db.delete(record)
        db.commit()
        sent += 1
    return sent
