import json

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core import config, scheduler
from app.core.envelope import BETA_FEEDBACK_ANSWERS, BETA_SIGNUP_EMAIL, contact_of, unseal_service
from app.core.limiter import client_ip
from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.models.access_code import AccessCode
from app.models.alias import Alias
from app.models.beta import BetaFeedback, BetaSignup
from app.models.key import Key
from app.plans import ADMIN_KEYS
from app.routes.beta import get_existing_key
from app.services import beta_service, billing_service, launch_service
from app.services.access_service import revoke_code

router = APIRouter(prefix="/admin/beta", tags=["Admin"], dependencies=[Depends(ip_limit("admin", 120, 60))])


def require_admin(request: Request, key: Key = Depends(get_existing_key)) -> Key:
    allowed_ip = not config.ADMIN_ALLOWED_IPS or client_ip(request) in config.ADMIN_ALLOWED_IPS
    if not allowed_ip or key.status != "active" or not (key.is_admin or key.key_id in ADMIN_KEYS):
        raise HTTPException(status_code=404, detail="Not Found")
    return key


PAYMENT_ENDED = ("canceled", "unpaid", "incomplete_expired")


def _iso(value):
    return value.isoformat() if value else None


@router.get("")
def overview(admin: Key = Depends(require_admin), db: Session = Depends(get_db)):
    now = beta_service.now_utc()
    signups = db.query(BetaSignup).filter(BetaSignup.phase == "private")
    private = {
        "open": beta_service.capacity("private", now) is not None,
        "capacity": beta_service.capacity("private", now),
        "seats_taken": beta_service.seats_taken(db, "private", now),
        "waiting": signups.filter(BetaSignup.status == "waiting").count(),
        "invited": signups.filter(BetaSignup.status == "invited").count(),
        "registered": signups.filter(BetaSignup.status == "registered").count(),
        "opens_at": _iso(beta_service.phase_opens_at("private")),
        "signups_close_at": _iso(beta_service.signups_close_at("private")),
        "ends_at": _iso(beta_service.phase_ends_at("private")),
        "invite_url": beta_service.signup_url("private") if config.BETA_PRIVATE_INVITE_TOKEN else None,
    }
    launch = {
        "at": _iso(config.LAUNCH_AT),
        "opens_at": _iso(launch_service.opens_at()),
        "stage": launch_service.stage(now),
        "waitlist": launch_service.count(db),
        "notify_enabled": config.LAUNCH_NOTIFY_ENABLED,
        "billing_ready": billing_service.configured(),
        "signup_open": launch_service.signup_open(now),
    }
    open_keys = (
        db.query(Key)
        .outerjoin(AccessCode, AccessCode.key_id == Key.id)
        .filter(AccessCode.id.is_(None), Key.is_admin.is_(False), Key.key_id.notin_(ADMIN_KEYS))
    )
    public_beta = {
        "at": _iso(config.PUBLIC_BETA_AT),
        "ends_at": _iso(config.LAUNCH_AT),
        "open": launch_service.stage(now) == "public_beta",
        "signups": open_keys.count(),
        "awaiting_card": open_keys.filter(Key.status == "pending_payment").count(),
        "trialing": open_keys.filter(Key.subscription_status == "trialing").count(),
        "paying": open_keys.filter(Key.subscription_status == "active").count(),
        "ended": open_keys.filter(Key.subscription_status.in_(PAYMENT_ENDED)).count(),
        "with_alias": open_keys.filter(Key.id.in_(db.query(Alias.key_id))).count(),
        "aliases": db.query(Alias).filter(Alias.key_id.in_(open_keys.with_entities(Key.id))).count(),
    }

    testers = []
    rows = db.query(AccessCode, Key).outerjoin(Key, Key.id == AccessCode.key_id).order_by(AccessCode.id).all()
    for access, key in rows:
        signup = db.query(BetaSignup).filter(BetaSignup.id == access.signup_id).first() if access.signup_id else None
        contact = None
        if key and key.contact_email:
            contact = contact_of(key)
        elif signup:
            contact = unseal_service(db, BETA_SIGNUP_EMAIL, signup.email)
        testers.append({
            "code_id": access.id,
            "phase": access.phase,
            "code_status": access.status,
            "created_at": _iso(access.created_at),
            "expires_at": _iso(access.expires_at),
            "used_at": _iso(access.used_at),
            "contact": contact,
            "key_id": key.id if key else None,
            "key_status": key.status if key else None,
            "suspension_reason": key.suspension_reason if key else None,
            "feedback_due_at": _iso(key.feedback_due_at) if key else None,
            "reminded_at": _iso(key.feedback_reminded_at) if key else None,
            "feedback_count": db.query(BetaFeedback).filter(BetaFeedback.key_id == key.id).count() if key else 0,
            "aliases": db.query(Alias).filter(Alias.key_id == key.id).count() if key else 0,
        })

    registered = [t for t in testers if t["key_id"]]
    metrics = {
        "testers": len(registered),
        "with_alias": sum(1 for t in registered if t["aliases"] > 0),
        "aliases": sum(t["aliases"] for t in registered),
        "feedback": db.query(BetaFeedback).count(),
        "suspended": sum(1 for t in registered if t["key_status"] == "suspended"),
    }
    return {"phases": {"private": private}, "public_beta": public_beta, "launch": launch, "metrics": metrics, "testers": testers}


@router.get("/feedback")
def feedback(admin: Key = Depends(require_admin), db: Session = Depends(get_db)):
    rows = db.query(BetaFeedback).order_by(BetaFeedback.submitted_at.desc()).limit(500).all()
    return [
        {
            "id": row.id,
            "key_id": row.key_id,
            "submitted_at": _iso(row.submitted_at),
            "is_final": row.is_final,
            "answers": json.loads(unseal_service(db, BETA_FEEDBACK_ANSWERS, row.answers)),
        }
        for row in rows
    ]


@router.post("/codes/{code_id}/revoke")
def revoke(code_id: int, admin: Key = Depends(require_admin), db: Session = Depends(get_db)):
    access = revoke_code(db, code_id=code_id)
    if not access:
        raise HTTPException(status_code=404, detail="Code introuvable")
    beta_service.process_queue(db, access.phase)
    return {"status": "revoked"}


@router.post("/keys/{key_id}/reactivate")
def reactivate(key_id: int, admin: Key = Depends(require_admin), db: Session = Depends(get_db)):
    key = db.query(Key).filter(Key.id == key_id).first()
    if not key or key.status != "suspended":
        raise HTTPException(status_code=404, detail="Clé introuvable ou déjà active")
    key.status = billing_service.status_after_suspension(db, key)
    key.suspension_reason = None
    key.feedback_reminded_at = None
    if key.feedback_due_at and key.feedback_due_at < beta_service.now_utc():
        key.feedback_due_at = beta_service.now_utc() + beta_service.FEEDBACK_PERIOD["private"]
    db.commit()
    return {"status": key.status}


@router.post("/tick")
def run_tick(admin: Key = Depends(require_admin)):
    report = scheduler.run_beta_tick()
    if report is None:
        raise HTTPException(status_code=409, detail="TICK_IN_PROGRESS")
    return report
