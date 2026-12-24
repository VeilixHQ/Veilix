import logging
from datetime import datetime, timedelta

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app.core import config
from app.core.encryption import hash_email
from app.core.envelope import INTEREST_SIGNUP_EMAIL, seal_service
from app.db.session import SessionLocal
from app.models.interest import InterestSignup
from app.services import email_service, launch_service
from app.services.beta_service import address_of, now_utc, readable, seat_identity

logger = logging.getLogger("veilix.interest")

BATCH_SIZE = 200
CONFIRM_TTL = timedelta(days=7)
SCHEDULE = (timedelta(0), timedelta(days=3), timedelta(days=10))
RETRY = timedelta(hours=1)
KEPT_AT_MOST = timedelta(days=14)


def leave_token(record: InterestSignup) -> str:
    return launch_service.signed_token("interest-leave", record)


def confirm_token(record: InterestSignup) -> str:
    return launch_service.signed_token("interest-confirm", record)


def confirm_url(record: InterestSignup) -> str:
    return f"{config.FRONTEND_URL}/pas-encore-decide#inscription={confirm_token(record)}"


def leave_url(record: InterestSignup) -> str:
    return f"{config.FRONTEND_URL}/pas-encore-decide#retrait={leave_token(record)}"


def one_click_url(record: InterestSignup) -> str | None:
    return f"https://{config.API_HOST}/interest/leave/{leave_token(record)}" if config.API_HOST else None


def _record_for(db: Session, token: str, expected) -> InterestSignup | None:
    return launch_service.record_for(db, token, expected, InterestSignup)


def purge(db: Session, now: datetime) -> int:
    purged = db.query(InterestSignup).filter(or_(
        InterestSignup.confirmed_at.is_(None) & (InterestSignup.created_at <= now - CONFIRM_TTL),
        InterestSignup.confirmed_at <= now - KEPT_AT_MOST,
    )).delete(synchronize_session=False)
    db.commit()
    return purged


def _forget_unconfirmed(number: int) -> None:
    with SessionLocal() as db:
        db.query(InterestSignup).filter(InterestSignup.id == number, InterestSignup.confirmed_at.is_(None)).delete(synchronize_session=False)
        db.commit()


def _send_confirm_request(number: int, address: str, link: str) -> None:
    try:
        email_service.send_interest_confirm(address, link)
    except Exception as exc:
        logger.error("Envoi de la demande de confirmation impossible : %s", type(exc).__name__)
        _forget_unconfirmed(number)


def signup(db: Session, email: str, consent: bool, tasks: BackgroundTasks) -> bool:
    if not consent:
        raise HTTPException(status_code=400, detail="Votre accord est nécessaire pour recevoir ces messages.")
    now = now_utc()
    if not launch_service.signup_open(now):
        raise HTTPException(status_code=409, detail="Veilix n'est pas encore ouvert : inscrivez-vous à la liste d'attente.")
    address = email.strip()
    digest = hash_email(seat_identity(address))
    purge(db, now)
    if db.query(InterestSignup).filter(InterestSignup.email_hmac == digest).first():
        return False
    record = InterestSignup(email=seal_service(db, INTEREST_SIGNUP_EMAIL, address), email_hmac=digest, consent_at=now, created_at=now)
    db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    db.refresh(record)
    tasks.add_task(_send_confirm_request, record.id, address, confirm_url(record))
    return True


def confirm(db: Session, token: str) -> bool:
    record = _record_for(db, token, confirm_token)
    if not record:
        return False
    if record.confirmed_at is not None:
        return True
    now = now_utc()
    if record.created_at <= now - CONFIRM_TTL:
        return False
    record.confirmed_at = now
    record.consent_at = now
    record.next_at = now
    db.commit()
    return True


def leave(db: Session, token: str) -> bool:
    record = _record_for(db, token, leave_token)
    if not record:
        return False
    db.delete(record)
    db.commit()
    return True


def count(db: Session) -> int:
    return db.query(InterestSignup).filter(InterestSignup.confirmed_at.isnot(None)).count()


def send_due(db: Session, now: datetime | None = None) -> int:
    now = now or now_utc()
    purge(db, now)
    if not launch_service.signup_open(now):
        return 0
    sent = 0
    due = db.query(InterestSignup.id).filter(InterestSignup.next_at <= now).order_by(InterestSignup.next_at).limit(BATCH_SIZE).all()
    for (number,) in due:
        record = db.get(InterestSignup, number, populate_existing=True)
        if record is None:
            continue
        address = readable(db, record.id, lambda: address_of(db, record, INTEREST_SIGNUP_EMAIL))
        step = record.messages_sent
        delivered = False
        if address is not None:
            try:
                email_service.send_interest_message(address, step, leave_url(record), one_click_url(record))
                delivered = True
            except Exception as exc:
                logger.error("Envoi d'un message « pas encore décidé » impossible, à reprendre : %s", type(exc).__name__)
        if not delivered:
            record.next_at = now + RETRY
        elif step + 1 >= len(SCHEDULE):
            db.delete(record)
        else:
            record.messages_sent = step + 1
            record.next_at = record.confirmed_at + SCHEDULE[step + 1]
        try:
            db.commit()
        except StaleDataError:
            db.rollback()
        sent += delivered
    return sent
