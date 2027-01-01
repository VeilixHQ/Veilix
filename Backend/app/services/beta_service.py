import hmac
import json
import logging
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import or_, and_, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app import plans
from app.core import config
from app.core.dates import date_fr as _date_fr, day_fr as _day_fr
from app.core.encryption import hash_email
from app.core.envelope import BETA_FEEDBACK_ANSWERS, BETA_SIGNUP_EMAIL, contact_of, forget, seal_service, unseal_service, unseal_service_for
from app.db.session import SessionLocal
from app.models.access_code import AccessCode
from app.models.alias import Alias
from app.models.beta import BetaFeedback, BetaSignup
from app.models.destination import DestinationVerification
from app.models.key import Key
from app.services import destination_service, email_service
from app.services.access_service import create_code

logger = logging.getLogger("veilix.beta")

PHASES = ("private",)
FEEDBACK_PERIOD = {"private": timedelta(days=7), "public": timedelta(days=14)}
REMINDER_GRACE = timedelta(hours=48)
FINAL_FEEDBACK_NOTICE = timedelta(hours=48)
MAX_UNAVAILABLE_KEYS = 3
DUE_NOTICE = timedelta(hours=24)
FIRST_FEEDBACK_DELAY = timedelta(days=7)
MIN_USAGE_BEFORE_FEEDBACK = timedelta(days=3)
FEEDBACK_FORM_PATH = "/dashboard?retour=1"


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


PLUS_ADDRESSING_DOMAINS = (
    "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr",
    "proton.me", "protonmail.com", "pm.me", "icloud.com", "me.com", "fastmail.com",
)
DOTLESS_DOMAINS = ("gmail.com",)
DOMAIN_SYNONYMS = {"googlemail.com": "gmail.com", "protonmail.com": "proton.me", "pm.me": "proton.me", "me.com": "icloud.com"}


ANSWERS_OWNER = "_compte"


def seat_identity(address: str) -> str:
    local, _, domain = address.strip().lower().rpartition("@")
    if domain in PLUS_ADDRESSING_DOMAINS:
        local = local.split("+", 1)[0]
    domain = DOMAIN_SYNONYMS.get(domain, domain)
    if domain in DOTLESS_DOMAINS:
        local = local.replace(".", "")
    return f"{local}@{domain}"


def mailbox(address: str) -> str:
    local, _, domain = seat_identity(address).rpartition("@")
    return f"{local.split('+', 1)[0]}@{domain}"


def address_of(db: Session, record, purpose: str = BETA_SIGNUP_EMAIL) -> str:
    def belongs(address: str) -> bool:
        return record.email_hmac in (hash_email(seat_identity(address)), hash_email(address))

    return unseal_service_for(db, purpose, record.email, belongs)


def readable(db: Session, number: int, read) -> str | None:
    try:
        return read()
    except HTTPException as exc:
        db.rollback()
        if exc.status_code == 503:
            raise
        logger.error("Adresse illisible, ligne %s laissée de côté.", number)
        return None


def answers_of(db: Session, record: BetaFeedback) -> dict:
    stored = json.loads(unseal_service(db, BETA_FEEDBACK_ANSWERS, record.answers))
    owner = stored.pop(ANSWERS_OWNER, record.key_id)
    if owner != record.key_id:
        raise HTTPException(status_code=500, detail="Erreur de déchiffrement — valeur d'une autre ligne.")
    return stored


def _frontend(path: str) -> str:
    return f"{config.FRONTEND_URL}{path}"


def signup_url(phase: str) -> str:
    if phase == "private" and config.BETA_PRIVATE_INVITE_TOKEN:
        return _frontend(f"/beta#invitation={quote(config.BETA_PRIVATE_INVITE_TOKEN, safe='')}")
    return _frontend("/beta")


def phase_ends_at(phase: str) -> datetime | None:
    return config.BETA_PRIVATE_ENDS_AT if phase == "private" else None


def phase_opens_at(phase: str) -> datetime | None:
    return config.BETA_PRIVATE_OPENS_AT if phase == "private" else None


def signups_close_at(phase: str) -> datetime | None:
    if phase != "private":
        return None
    return config.BETA_PRIVATE_SIGNUPS_CLOSE_AT or phase_ends_at(phase)


def phase_running(phase: str, now: datetime) -> bool:
    ends = phase_ends_at(phase)
    return ends is None or now < ends


def _finished_phases(now: datetime) -> list[str]:
    return [phase for phase in PHASES if not phase_running(phase, now)]


def capacity(phase: str, now: datetime) -> int | None:
    if phase != "private" or not phase_running(phase, now):
        return None
    opens = phase_opens_at(phase)
    close = signups_close_at(phase)
    if close and now >= close:
        return None
    if not config.BETA_PRIVATE_INVITE_TOKEN or (opens and now < opens):
        return None
    return config.BETA_PRIVATE_SEATS


def seats_taken(db: Session, phase: str, now: datetime) -> int:
    return (
        db.query(AccessCode)
        .filter(
            AccessCode.phase == phase,
            AccessCode.signup_id.isnot(None),
            or_(AccessCode.status == "used", and_(AccessCode.status == "unused", AccessCode.expires_at > now)),
        )
        .count()
    )


def _lock_phase(db: Session, phase: str) -> None:
    db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:name))"), {"name": f"veilix-beta-{phase}"})


def waiting_position(db: Session, signup: BetaSignup) -> int:
    return (
        db.query(BetaSignup)
        .filter(BetaSignup.phase == signup.phase, BetaSignup.status == "waiting", BetaSignup.queued_at <= signup.queued_at)
        .count()
    )


def process_queue(db: Session, phase: str, now: datetime | None = None) -> int:
    now = now or now_utc()
    seats = capacity(phase, now)
    if seats is None:
        return 0
    invited = 0
    unreadable: set[int] = set()
    while True:
        _lock_phase(db, phase)
        if seats_taken(db, phase, now) >= seats:
            db.rollback()
            break
        signup = (
            db.query(BetaSignup)
            .filter(BetaSignup.phase == phase, BetaSignup.status == "waiting", BetaSignup.id.notin_(unreadable))
            .order_by(BetaSignup.queued_at, BetaSignup.id)
            .first()
        )
        if not signup:
            db.rollback()
            break
        number = signup.id
        email = readable(db, number, lambda: address_of(db, signup))
        if email is None:
            unreadable.add(number)
            continue
        code = create_code(db, phase, config.BETA_CODE_VALID_DAYS, signup_id=number)
        signup.status = "invited"
        signup.invited_at = now
        expires_at = now + timedelta(days=config.BETA_CODE_VALID_DAYS)
        db.commit()
        try:
            email_service.send_beta_code(email, phase, code, _frontend("/access?mode=code"), expires_at)
        except Exception as exc:
            logger.error("Envoi du code bêta impossible : %s", type(exc).__name__)
            db.query(AccessCode).filter(AccessCode.signup_id == signup.id).delete(synchronize_session=False)
            signup.status = "waiting"
            signup.invited_at = None
            db.commit()
            break
        invited += 1
    return invited


def _place_in_queue(phase: str, signup_id: int, address: str, now: datetime) -> None:
    db = SessionLocal()
    try:
        process_queue(db, phase, now)
        record = db.get(BetaSignup, signup_id)
        if record is None or record.status != "waiting":
            return
        try:
            email_service.send_beta_waitlist(address, phase, waiting_position(db, record))
        except Exception as exc:
            logger.error("Envoi de la confirmation de liste d'attente impossible : %s", type(exc).__name__)
    finally:
        db.close()


def signup(db: Session, phase: str, email: str, consent: bool, tasks: BackgroundTasks, invite_token: str | None = None) -> bool:
    if not consent:
        raise HTTPException(status_code=400, detail="Les conditions de participation doivent être acceptées.")
    if phase == "private":
        expected = config.BETA_PRIVATE_INVITE_TOKEN
        if not expected or not hmac.compare_digest((invite_token or "").encode(), expected.encode()):
            raise HTTPException(status_code=403, detail="Lien d'invitation invalide.")
    now = now_utc()
    if capacity(phase, now) is None:
        raise HTTPException(status_code=409, detail="Les inscriptions à cette bêta ne sont pas ouvertes.")

    address = email.strip()
    digest = hash_email(seat_identity(address))
    record = db.query(BetaSignup).filter(BetaSignup.email_hmac == digest).first()
    if record and record.status != "expired":
        return False
    if record:
        record.phase = phase
        record.status = "waiting"
        record.consent_at = now
        record.queued_at = now
        record.invited_at = None
    else:
        record = BetaSignup(phase=phase, email=seal_service(db, BETA_SIGNUP_EMAIL, address), email_hmac=digest, status="waiting", consent_at=now, created_at=now, queued_at=now)
        db.add(record)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return False
    tasks.add_task(_place_in_queue, phase, record.id, address, now)
    return True


def is_admin_key(key: Key) -> bool:
    return bool(key.is_admin) or key.key_id in plans.ADMIN_KEYS


def phase_of_key(db: Session, key: Key) -> str | None:
    if is_admin_key(key):
        return None
    access = db.query(AccessCode).filter(AccessCode.key_id == key.id).first()
    return access.phase if access else None


def final_deadline(phase: str) -> datetime | None:
    ends = phase_ends_at(phase)
    return ends - FINAL_FEEDBACK_NOTICE if ends else None


def in_final_window(phase: str, now: datetime, active_since: datetime | None = None) -> bool:
    deadline = final_deadline(phase)
    if deadline is None or now < deadline - FEEDBACK_PERIOD[phase]:
        return False
    return active_since is None or now >= deadline or now >= active_since + MIN_USAGE_BEFORE_FEEDBACK


def feedback_due_after(phase: str, start: datetime, delay: timedelta) -> datetime | None:
    due = start + delay
    deadline = final_deadline(phase)
    if deadline:
        due = min(due, max(deadline, start + MIN_USAGE_BEFORE_FEEDBACK))
    ends = phase_ends_at(phase)
    if ends and due > ends:
        return None
    return due


def first_feedback_due(phase: str, activated_at: datetime) -> datetime | None:
    return feedback_due_after(phase, activated_at, FIRST_FEEDBACK_DELAY)


def status_for(db: Session, key: Key, now: datetime | None = None) -> dict:
    now = now or now_utc()
    phase = phase_of_key(db, key)
    if not phase:
        return {"phase": None}
    return {
        "phase": phase,
        "ends_at": phase_ends_at(phase),
        "feedback_due_at": key.feedback_due_at,
        "overdue": bool(key.feedback_due_at and key.feedback_due_at < now),
        "reminded": key.feedback_reminded_at is not None,
        "final_window": in_final_window(phase, now, key.created_at),
        "final_sent": key.final_feedback_at is not None,
        "suspended_for_feedback": key.status == "suspended" and key.suspension_reason == "feedback",
        "feedback_count": db.query(BetaFeedback).filter(BetaFeedback.key_id == key.id).count(),
    }


def submit_feedback(db: Session, key: Key, answers: dict, now: datetime | None = None) -> dict:
    now = now or now_utc()
    phase = phase_of_key(db, key)
    if not phase:
        raise HTTPException(status_code=404, detail="Cette clé ne participe pas à la bêta.")
    is_final = in_final_window(phase, now, key.created_at)
    db.add(BetaFeedback(key_id=key.id, submitted_at=now, is_final=is_final, answers=seal_service(db, BETA_FEEDBACK_ANSWERS, json.dumps({**answers, ANSWERS_OWNER: key.id}, ensure_ascii=False))))
    if is_final:
        key.final_feedback_at = now
        key.feedback_due_at = None
    else:
        key.feedback_due_at = feedback_due_after(phase, now, FEEDBACK_PERIOD[phase])
    key.feedback_reminded_at = None
    key.feedback_notified_at = None
    reactivated = False
    if key.status == "suspended" and key.suspension_reason == "feedback" and phase_running(phase, now):
        from app.services import billing_service

        key.status = billing_service.status_after_suspension(db, key, now)
        key.suspension_reason = None
        reactivated = key.status == "active"
        try:
            billing_service.resume_collection(key)
        except HTTPException:
            logger.error("Prélèvements non repris après une réactivation, compte %d.", key.id)
    db.commit()
    if reactivated and key.contact_email:
        try:
            email_service.send_beta_reactivated(contact_of(key))
        except Exception as exc:
            logger.error("Envoi de la réactivation impossible : %s", type(exc).__name__)
    return status_for(db, key, now)


def delete_account(db: Session, key: Key) -> None:
    from app.services import billing_service, contract_service, reply_service, trace_service

    confirm_end = contract_service.closing_message(db, key, now_utc())
    if key.stripe_customer_id and config.STRIPE_SECRET_KEY:
        billing_service.expire_open_sessions(key.stripe_customer_id)
    billing_service.forget_prepared(key.id)
    billing_service.cancel_subscription(key)
    billing_service.erase_customer(key)
    owner_id = key.id
    key = db.query(Key).filter(Key.id == owner_id).populate_existing().with_for_update().first()
    if key is None:
        db.rollback()
        return
    access = db.query(AccessCode).filter(AccessCode.key_id == key.id).first()
    phase = access.phase if access else None
    banned = access is not None and key.status == "suspended" and key.suspension_reason == "fraud"
    banned_contact = _contact(key) if banned else None
    if key.status == "suspended" and key.suspension_reason == "abuse":
        reply_service.ban_replies(db, [item["email"] for item in destination_service.list_destinations(db, key.id)])

    destination_service.forget_delivery_health(db, key.id)
    trace_service.forget_account(db, key.id)
    db.query(Alias).filter(Alias.key_id == key.id).delete(synchronize_session=False)
    db.query(DestinationVerification).filter(DestinationVerification.key_id == key.id).delete(synchronize_session=False)
    db.query(BetaFeedback).filter(BetaFeedback.key_id == key.id).delete(synchronize_session=False)
    if access:
        signup_id = access.signup_id
        if banned:
            access.key_id = None
            access.signup_id = None
        else:
            db.delete(access)
        db.flush()
        if banned:
            _ban_address(db, phase, signup_id, banned_contact)
        elif signup_id:
            db.query(BetaSignup).filter(BetaSignup.id == signup_id).delete(synchronize_session=False)
    db.delete(key)
    db.commit()
    forget(owner_id)
    if confirm_end:
        confirm_end()
    if phase:
        process_queue(db, phase)


def _ban_address(db: Session, phase: str, signup_id: int | None, contact: str | None) -> None:
    records = []
    if signup_id:
        records.append(db.get(BetaSignup, signup_id))
    if contact:
        digest = hash_email(seat_identity(contact))
        existing = db.query(BetaSignup).filter(BetaSignup.email_hmac == digest).first()
        if existing is None:
            now = now_utc()
            existing = BetaSignup(phase=phase, email_hmac=digest, consent_at=now, created_at=now, queued_at=now)
            db.add(existing)
        records.append(existing)
    for record in records:
        if record is not None:
            record.status = "revoked"
            record.email = None
            record.invited_at = None


def _beta_keys(db: Session):
    return (
        db.query(Key)
        .join(AccessCode, AccessCode.key_id == Key.id)
        .filter(Key.is_admin.is_(False), Key.key_id.notin_(plans.ADMIN_KEYS))
    )


def _contact(key: Key) -> str | None:
    return contact_of(key) if key.contact_email else None


def _with_contact(db: Session, keys: list[Key]):
    failures = 0
    for key in keys:
        try:
            address = readable(db, key.id, lambda: _contact(key))
        except HTTPException:
            failures += 1
            if failures >= MAX_UNAVAILABLE_KEYS:
                raise
            logger.error("Clé de chiffrement inutilisable pour le compte %s, remis au prochain passage.", key.id)
            continue
        failures = 0
        yield key, address


def expire_unused_codes(db: Session, now: datetime) -> int:
    expired = (
        db.query(AccessCode, BetaSignup)
        .join(BetaSignup, BetaSignup.id == AccessCode.signup_id)
        .filter(AccessCode.status == "unused", AccessCode.expires_at <= now, BetaSignup.status == "invited")
        .all()
    )
    released = 0
    for access, record in expired:
        address = readable(db, record.id, lambda: address_of(db, record))
        access.status = "released"
        record.status = "expired"
        db.commit()
        released += 1
        if address is None:
            continue
        try:
            if capacity(record.phase, now) is None and config.PUBLIC_BETA_AT:
                email_service.send_beta_code_expired(address, _frontend("/beta"), config.PUBLIC_BETA_AT)
            else:
                email_service.send_beta_code_expired(address, signup_url(record.phase))
        except Exception as exc:
            logger.error("Envoi de l'expiration impossible : %s", type(exc).__name__)
    return released


def _release(db: Session, *conditions) -> int:
    from app.services import billing_service

    released = 0
    for key in billing_service.locked_keys(db, Key.status == "pending_payment", Key.is_admin.is_(False), *conditions):
        try:
            if billing_service.payment_under_way(key):
                db.commit()
                continue
            delete_account(db, key)
        except HTTPException:
            db.rollback()
            logger.error("Stripe injoignable : compte non payé conservé jusqu'au prochain passage.")
            continue
        except SQLAlchemyError as exc:
            db.rollback()
            logger.error("Compte non payé conservé jusqu'au prochain passage : %s", type(exc).__name__)
            continue
        released += 1
    return released


def release_unpaid(db: Session, now: datetime) -> int:
    from app.services.billing_service import NEVER_PAID_STATUSES

    return _release(
        db,
        Key.key_id.notin_(plans.ADMIN_KEYS),
        Key.id.in_(db.query(AccessCode.key_id).filter(AccessCode.phase == "public", AccessCode.key_id.isnot(None))),
        Key.terms_accepted_at <= now - timedelta(days=config.BETA_CODE_VALID_DAYS),
        or_(Key.subscription_status.is_(None), Key.subscription_status.in_(NEVER_PAID_STATUSES)),
    )


def release_abandoned_signups(db: Session, now: datetime) -> int:
    return _release(
        db,
        Key.stripe_subscription_id.is_(None),
        Key.terms_accepted_at <= now - timedelta(days=config.BETA_CODE_VALID_DAYS),
        Key.id.notin_(db.query(AccessCode.key_id).filter(AccessCode.key_id.isnot(None))),
        Key.id.notin_(db.query(Alias.key_id)),
    )


def notify_due(db: Session, now: datetime) -> int:
    upcoming = (
        _beta_keys(db)
        .filter(
            AccessCode.phase.notin_(_finished_phases(now)),
            Key.status == "active",
            Key.feedback_due_at.isnot(None),
            Key.feedback_due_at > now,
            Key.feedback_due_at <= now + DUE_NOTICE,
            Key.feedback_notified_at.is_(None),
            Key.final_feedback_at.is_(None),
        )
        .all()
    )
    sent = 0
    for key, address in _with_contact(db, upcoming):
        if not address:
            continue
        phase = phase_of_key(db, key)
        final = bool(phase and in_final_window(phase, now, key.created_at))
        try:
            email_service.send_feedback_due(address, key.feedback_due_at, _frontend(FEEDBACK_FORM_PATH), final)
        except Exception as exc:
            logger.error("Envoi de l'échéance impossible : %s", type(exc).__name__)
            continue
        key.feedback_notified_at = now
        db.commit()
        sent += 1
    return sent


def send_reminders(db: Session, now: datetime) -> int:
    due = (
        _beta_keys(db)
        .filter(
            AccessCode.phase.notin_(_finished_phases(now)),
            Key.status == "active",
            Key.feedback_due_at.isnot(None),
            Key.feedback_due_at < now,
            Key.feedback_reminded_at.is_(None),
            Key.final_feedback_at.is_(None),
        )
        .all()
    )
    sent = 0
    for key, address in _with_contact(db, due):
        if not address:
            continue
        try:
            email_service.send_feedback_reminder(address, key.feedback_due_at, _frontend(FEEDBACK_FORM_PATH))
        except Exception as exc:
            logger.error("Envoi du rappel impossible : %s", type(exc).__name__)
            continue
        key.feedback_reminded_at = now
        db.commit()
        sent += 1
    return sent


def suspend_overdue(db: Session, now: datetime) -> int:
    overdue = (
        _beta_keys(db)
        .filter(
            AccessCode.phase.notin_(_finished_phases(now)),
            Key.status == "active",
            Key.feedback_reminded_at.isnot(None),
            Key.feedback_reminded_at <= now - REMINDER_GRACE,
            Key.feedback_due_at < now,
        )
        .all()
    )
    suspended = 0
    for key, address in _with_contact(db, overdue):
        key.status = "suspended"
        key.suspension_reason = "feedback"
        db.commit()
        suspended += 1
        if address:
            try:
                email_service.send_beta_suspended(address, _frontend(FEEDBACK_FORM_PATH))
            except Exception as exc:
                logger.error("Envoi de la suspension impossible : %s", type(exc).__name__)
    return suspended


def notify_closing(db: Session, now: datetime) -> int:
    notified = 0
    for phase in PHASES:
        if phase_running(phase, now):
            continue
        keys = (
            _beta_keys(db)
            .filter(AccessCode.phase == phase, Key.beta_closed_notified_at.is_(None), Key.status != "pending_payment")
            .all()
        )
        for key, address in _with_contact(db, keys):
            key.beta_closed_notified_at = now
            db.commit()
            if address:
                try:
                    email_service.send_beta_closing(address, phase, config.LAUNCH_AT)
                except Exception as exc:
                    logger.error("Envoi de la clôture impossible : %s", type(exc).__name__)
            notified += 1
    return notified


def purge_finished_signups(db: Session, now: datetime) -> int:
    finished = _finished_phases(now)
    if not finished:
        return 0
    purged = db.query(BetaSignup).filter(BetaSignup.phase.in_(finished)).delete(synchronize_session=False)
    db.commit()
    return purged


def _steps(db: Session, now: datetime) -> tuple:
    from app.services import billing_service, billing_watch_service, contract_service, launch_service, trial_service

    return (
        ("expired", lambda: expire_unused_codes(db, now)),
        ("released_unpaid", lambda: release_unpaid(db, now)),
        ("abandoned_signups", lambda: release_abandoned_signups(db, now)),
        ("due_notices", lambda: notify_due(db, now)),
        ("reminders", lambda: send_reminders(db, now)),
        ("suspended", lambda: suspend_overdue(db, now)),
        ("closing", lambda: notify_closing(db, now)),
        ("purged_signups", lambda: purge_finished_signups(db, now)),
        ("invited", lambda: sum(process_queue(db, phase, now) for phase in PHASES)),
        ("opening_watched", lambda: launch_service.watch_opening(db, now)),
        ("registrations_watched", lambda: launch_service.watch_registrations(now)),
        ("launch_notified", lambda: launch_service.notify_launch(db, now)),
        ("payment_requested", lambda: billing_service.require_payment_after_launch(db, now)),
        ("subscriptions_checked", lambda: billing_watch_service.reconcile(db, now)),
        ("subscriptions_ended", lambda: billing_watch_service.catch_ended(db, now)),
        ("collections_paused", lambda: billing_watch_service.pause_suspended(db, now)),
        ("collections_resumed", lambda: billing_watch_service.resume_active(db, now)),
        ("refunds_flagged", lambda: billing_watch_service.alert_refunds(db, now)),
        ("past_due_expired", lambda: billing_service.expire_past_due(db, now)),
        ("trial_cards_purged", lambda: trial_service.purge(db, now)),
        ("pack_seats_released", lambda: billing_service.release_unpaid_pack_seats(db, now)),
        ("renewals_noted", lambda: contract_service.note_renewals(db, now)),
        ("trials_noted", lambda: contract_service.note_trials(db, now)),
    )


def tick(db: Session, now: datetime | None = None) -> dict:
    report = {}
    for name, step in _steps(db, now or now_utc()):
        try:
            report[name] = step()
        except Exception as exc:
            db.rollback()
            logger.error("Échec de l'étape planifiée %s : %s", name, type(exc).__name__)
    return report
