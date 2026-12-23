from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.rate_limit import ip_limit
from app.core.security import get_current_key, require_key_header
from app.db.session import get_db
from app.models.key import Key
from app.plans import alias_quota, destination_limit, get_effective_plan
from app.schemas.key import (
    Badge,
    CheckCodeRequest,
    CheckCodeResponse,
    KeyAccountResponse,
    KeyResponse,
    RegisterKeyRequest,
    RotateKeyRequest,
    RotateKeyResponse,
    VerifyKeyRequest,
    VerifyKeyResponse,
)
from app.services import acquisition_service, launch_service, recovery_service
from app.services.access_service import badges_for, check_code, ensure_admin_key, register_open, register_with_code
from app.services.beta_service import now_utc
from app.services.alias_service import count_aliases, destinations_in_use
from app.routes.beta import get_existing_key
from app.services.key_service import get_key_by_id, reserve_rotation, rotate_key, rotation_notice_recipients, send_rotation_notice

router = APIRouter(tags=["Key"])


@router.post("/key/check-code", response_model=CheckCodeResponse, dependencies=[Depends(ip_limit("check-code", 10, 3600))])
def check(body: CheckCodeRequest, db: Session = Depends(get_db)):
    access = check_code(db, body.access_code)
    if not access:
        return CheckCodeResponse(valid=False)
    return CheckCodeResponse(valid=True, phase=access.phase, needs_contact=access.signup_id is None)


@router.post("/key/register", response_model=KeyResponse, dependencies=[Depends(ip_limit("register", 20, 3600))])
def register(body: RegisterKeyRequest, db: Session = Depends(get_db)):
    methods = [method for method in (body.recovery, body.additional_recovery) if method]
    recovery_service.check_new_methods(db, methods)
    code = (body.access_code or "").strip()
    if not code and not launch_service.signup_open(now_utc()):
        raise HTTPException(status_code=403, detail="Un code d'accès est nécessaire jusqu'au lancement officiel.")
    reservation = rate_limit.reserve_or_refuse("register-global", "all", config.REGISTER_GLOBAL_PER_HOUR, 3600, "Trop d'inscriptions en ce moment. Réessayez dans une heure.")
    try:
        if code:
            key = register_with_code(db, body.key_id, code, body.contact_email, body.accept_terms)
        else:
            key = register_open(db, body.key_id, body.contact_email, body.accept_terms)
    except Exception:
        rate_limit.release([reservation])
        raise
    acquisition_service.record_safely(db, "register", body.channel)
    recovery_saved = None
    for method in methods:
        try:
            recovery_service.add_method(db, key, method)
            recovery_saved = recovery_saved is not False
        except HTTPException:
            recovery_saved = False
    return KeyResponse(key_id=body.key_id, plan=key.plan, status=key.status, credits=key.credits, created_at=key.created_at, recovery_saved=recovery_saved)


@router.post("/key/verify", response_model=VerifyKeyResponse, dependencies=[Depends(ip_limit("verify", 120, 60))])
def verify(body: VerifyKeyRequest, db: Session = Depends(get_db)):
    key = get_key_by_id(db, body.key_id) or ensure_admin_key(db, body.key_id)
    if not key:
        return VerifyKeyResponse(exists=False)

    effective = get_effective_plan(key.key_id, key.plan, key.is_admin)
    return VerifyKeyResponse(exists=True, plan=effective, status=key.status)


@router.get("/key/me", response_model=KeyAccountResponse, dependencies=[Depends(ip_limit("me", 120, 60))])
def me(key: Key = Depends(get_current_key), db: Session = Depends(get_db)):
    plan = get_effective_plan(key.key_id, key.plan, key.is_admin)
    return KeyAccountResponse(
        plan=plan,
        status=key.status,
        credits=key.credits,
        aliases_used=count_aliases(db, key),
        alias_quota=alias_quota(plan),
        destinations_used=len(destinations_in_use(db, key)),
        destination_limit=destination_limit(plan),
        created_at=key.created_at,
        badges=[Badge(**badge) for badge in badges_for(db, key)],
        custom_domains_available=config.CUSTOM_DOMAINS_ENABLED,
    )


@router.post("/key/rotate", response_model=RotateKeyResponse, dependencies=[Depends(require_key_header), Depends(ip_limit("key-rotate", 5, 3600))])
def rotate(body: RotateKeyRequest, tasks: BackgroundTasks, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    reservation = reserve_rotation(key)
    try:
        recipients = rotation_notice_recipients(db, key)
        removed, revoked, disabled = rotate_key(db, key, body.key_id)
    except BaseException:
        rate_limit.release([reservation])
        raise
    if recipients:
        tasks.add_task(send_rotation_notice, recipients)
    return RotateKeyResponse(recovery_methods_removed=removed, api_tokens_revoked=revoked, catch_alls_disabled=disabled)
