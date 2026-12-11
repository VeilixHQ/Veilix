import hashlib
import hmac
import logging
import re
from datetime import datetime

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config
from app.core.encryption import hash_email
from app.core.envelope import LAUNCH_SIGNUP_EMAIL, seal_service, unseal_service
from app.models.launch import LaunchSignup
from app.services import email_service
from app.services.beta_service import _day_fr, now_utc, seat_identity

logger = logging.getLogger("veilix.launch")

BATCH_SIZE = 300
LEAVE_TOKEN_PATTERN = re.compile(r"([0-9]{1,12})\.[0-9a-f]{32}")


def opens_at() -> datetime | None:
    dates = [value for value in (config.PUBLIC_BETA_AT, config.LAUNCH_AT) if value is not None]
    return min(dates) if dates else None


def signup_open(now: datetime) -> bool:
    from app.services import billing_service

    start = opens_at()
    return start is not None and now >= start and billing_service.configured()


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


def launch_day() -> str | None:
    start = opens_at()
    return _day_fr(start) if start else None


def leave_token(record: LaunchSignup) -> str:
    digest = hmac.new((config.HMAC_SECRET or "").encode(), f"launch-leave:{record.id}:{record.email_hmac}".encode(), hashlib.sha256).hexdigest()
    return f"{record.id}.{digest[:32]}"


def leave_url(record: LaunchSignup) -> str:
    return f"{config.FRONTEND_URL}/beta?retrait={leave_token(record)}"


def count(db: Session) -> int:
    return db.query(LaunchSignup).count()


def _send_waitlist_confirmation(address: str, day: str | None, leave_link: str) -> None:
    try:
        email_service.send_launch_waitlist(address, day, leave_link)
    except Exception as exc:
        logger.error("Envoi de la confirmation de liste d'attente impossible : %s", type(exc).__name__)


def signup(db: Session, email: str, consent: bool, tasks: BackgroundTasks) -> bool:
    if not consent:
        raise HTTPException(status_code=400, detail="Votre accord est nécessaire pour être prévenu du lancement.")
    now = now_utc()
    if not is_open(now):
        raise HTTPException(status_code=409, detail="Veilix est ouvert : la liste d'attente est close.")
    address = email.strip()
    digest = hash_email(seat_identity(address))
    if db.query(LaunchSignup).filter(LaunchSignup.email_hmac == digest).first():
        return False
    record = LaunchSignup(email=seal_service(db, LAUNCH_SIGNUP_EMAIL, address), email_hmac=digest, consent_at=now, created_at=now)
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    db.refresh(record)
    tasks.add_task(_send_waitlist_confirmation, address, launch_day(), leave_url(record))
    return True


def leave(db: Session, token: str) -> bool:
    match = LEAVE_TOKEN_PATTERN.fullmatch(token or "")
    if not match:
        return False
    record = db.get(LaunchSignup, int(match.group(1)))
    if not record or not hmac.compare_digest(leave_token(record), token):
        return False
    db.delete(record)
    db.commit()
    return True


def notify_launch(db: Session, now: datetime) -> int:
    if not config.LAUNCH_NOTIFY_ENABLED or not signup_open(now):
        return 0
    sent = 0
    for record in db.query(LaunchSignup).order_by(LaunchSignup.id).limit(BATCH_SIZE).all():
        address = unseal_service(db, LAUNCH_SIGNUP_EMAIL, record.email)
        try:
            email_service.send_launch_open(address, f"{config.FRONTEND_URL}/pricing", stage(now) == "public_beta")
        except Exception as exc:
            logger.error("Envoi de l'e-mail d'ouverture impossible : %s", type(exc).__name__)
            continue
        db.delete(record)
        db.commit()
        sent += 1
    return sent
