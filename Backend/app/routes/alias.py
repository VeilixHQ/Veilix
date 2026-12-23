from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.core.encryption import hash_email
from app.core.security import get_current_key, get_current_key_id, get_current_key_id_str, is_token_request, mask_email, require_key_header
from app.core import rate_limit
from app.core.rate_limit import enforce_daily_limit, enforce_protection_limit
from sqlalchemy.orm import object_session
from app.core.envelope import ALIAS_DESTINATION, unseal
from app.models.alias import Alias
from app.models.key import Key
from app.plans import destination_limit, get_effective_plan
from app.schemas.alias import AliasResponse, AliasSitesRequest, BlockedSenderResponse, BlockSenderRequest, CreateAliasRequest, MoveAliasRequest, UpdateAliasRequest
from app.services.alias_service import create_alias, get_alias, list_aliases, disable_alias, enable_alias, delete_alias, was_deleted
from app.services.destination_service import default_destination, destination_by_id, is_verified, move_alias, request_confirmation, resolve_id, set_default
from app.services import leak_service, notice_service, sender_block_service, site_service
from app.services.key_service import lock_account

router = APIRouter(tags=["Alias"])

TOKEN_GUESSES_PER_DAY = 5


def _check_token_destination(db: Session, key_id: int, destination: str) -> None:
    exhausted = rate_limit.count("token-destination", str(key_id), rate_limit.DAILY_WINDOW_SECONDS) >= TOKEN_GUESSES_PER_DAY
    if not exhausted and is_verified(db, key_id, hash_email(destination)):
        return
    if not exhausted:
        rate_limit.record("token-destination", str(key_id), rate_limit.DAILY_WINDOW_SECONDS)
    raise HTTPException(status_code=403, detail="KEY_REQUIRED")


def _destination_of(alias: Alias) -> str:
    return unseal(object_session(alias), alias.key_id, alias.destination_email, alias.key_version, context=ALIAS_DESTINATION)

def _to_response(alias: Alias, confirmation_sent: bool | None = None, masked: bool = False) -> AliasResponse:
    destination = _destination_of(alias)
    return AliasResponse(
        id=alias.id,
        alias_email=alias.alias_email,
        destination_email=mask_email(destination) if masked else destination,
        label=alias.label,
        status=alias.status,
        domain_id=alias.domain_id,
        forwarded_count=alias.forwarded_count or 0,
        blocked_count=alias.blocked_count or 0,
        undelivered_count=alias.undelivered_count or 0,
        leak_detected_at=alias.leak_detected_at,
        confirmation_sent=confirmation_sent,
        sites=site_service.sites_of(object_session(alias), alias),
        created_at=alias.created_at,
    )

def _block_response(block) -> BlockedSenderResponse:
    return BlockedSenderResponse(
        id=block.id,
        sender=sender_block_service.pattern_of(block),
        blocked_count=block.blocked_count or 0,
        created_at=block.created_at,
    )

def _send_confirmation_if_pending(db: Session, key_id: int, alias: Alias) -> bool | None:
    if alias.status != "pending":
        return None
    try:
        request_confirmation(db, key_id, _destination_of(alias), alias.email_hmac)
    except HTTPException:
        return False
    return True

@router.post("/alias", response_model=AliasResponse)
def create(body: CreateAliasRequest, tasks: BackgroundTasks, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    had_default = default_destination(db, key_id) is not None
    if body.destination_email:
        destination = str(body.destination_email)
        if via_token:
            _check_token_destination(db, key_id, destination)
    elif body.destination_id:
        destination = destination_by_id(db, key_id, body.destination_id)
    else:
        destination = default_destination(db, key_id)
        if not destination:
            raise HTTPException(status_code=400, detail="NO_DESTINATION")
    alias = create_alias(db, key_id, destination, body.label, body.domain_id, body.local_part, body.short, site_service.normalize(body.site))
    if alias.domain_id is not None and was_deleted(db, alias.domain_id, alias.alias_email):
        notice_service.access_added(tasks, db, db.get(Key, key_id), "alias")
    if via_token:
        return _to_response(alias, masked=True)
    confirmation_sent = _send_confirmation_if_pending(db, key_id, alias)
    if not had_default:
        set_default(db, key_id, alias.email_hmac)
    return _to_response(alias, confirmation_sent)

@router.get("/alias", response_model=list[AliasResponse])
def list_all(key_id: int = Depends(get_current_key_id), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    return [_to_response(alias, masked=via_token) for alias in list_aliases(db, key_id)]

@router.patch("/alias/{alias_id}/disable", response_model=AliasResponse)
def disable(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    if via_token:
        enforce_daily_limit(key_id_str)
    else:
        enforce_protection_limit(key_id_str)
    return _to_response(disable_alias(db, key_id, alias_id), masked=via_token)

@router.patch("/alias/{alias_id}/enable", response_model=AliasResponse)
def enable(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = enable_alias(db, key_id, alias_id)
    if via_token:
        return _to_response(alias, masked=True)
    confirmation_sent = _send_confirmation_if_pending(db, key_id, alias)
    return _to_response(alias, confirmation_sent)

@router.post("/alias/{alias_id}/resend-confirmation", dependencies=[Depends(require_key_header)])
def resend_confirmation(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = get_alias(db, key_id, alias_id)
    if alias.status != "pending":
        raise HTTPException(status_code=400, detail="Cet alias n'est pas en attente de confirmation.")
    request_confirmation(db, key_id, _destination_of(alias), alias.email_hmac)
    return {"status": "sent"}

@router.patch("/alias/{alias_id}", response_model=AliasResponse)
def update(alias_id: int, body: UpdateAliasRequest, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    lock_account(db, key_id)
    alias = get_alias(db, key_id, alias_id)
    alias.label = (body.label or "").strip() or None
    db.commit()
    db.refresh(alias)
    return _to_response(alias, masked=via_token)

@router.put("/alias/{alias_id}/sites", response_model=AliasResponse)
def set_sites(alias_id: int, body: AliasSitesRequest, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    lock_account(db, key_id)
    alias = site_service.replace(db, get_alias(db, key_id, alias_id), body.sites)
    return _to_response(alias, masked=via_token)

@router.patch("/alias/{alias_id}/destination", response_model=AliasResponse, dependencies=[Depends(require_key_header)])
def move(alias_id: int, body: MoveAliasRequest, tasks: BackgroundTasks, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    limit = destination_limit(get_effective_plan(key.key_id, key.plan, key.is_admin))
    source = _to_response(get_alias(db, key.id, alias_id)).destination_email
    addresses = notice_service.recipients(db, key)
    alias, record = move_alias(db, key.id, alias_id, resolve_id(db, key.id, body.destination_id), limit)
    moved = _to_response(alias)
    if record:
        notice_service.aliases_moved(tasks, db, key, addresses, record, source, moved.destination_email, 1)
    return moved

@router.delete("/alias/{alias_id}")
def remove(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), via_token: bool = Depends(is_token_request), db: Session = Depends(get_db)):
    if via_token:
        enforce_daily_limit(key_id_str)
    else:
        enforce_protection_limit(key_id_str)
    delete_alias(db, key_id, alias_id)
    return {"status": "deleted"}

@router.get("/alias/{alias_id}/blocked-senders", response_model=list[BlockedSenderResponse])
def list_blocked(alias_id: int, key_id: int = Depends(get_current_key_id), db: Session = Depends(get_db)):
    alias = get_alias(db, key_id, alias_id)
    return [_block_response(block) for block in sender_block_service.list_blocks(db, alias)]

@router.post("/alias/{alias_id}/blocked-senders", response_model=BlockedSenderResponse)
def block_sender(alias_id: int, body: BlockSenderRequest, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = get_alias(db, key_id, alias_id)
    return _block_response(sender_block_service.add_block(db, alias, body.sender))

@router.delete("/alias/{alias_id}/blocked-senders/{block_id}")
def unblock_sender(alias_id: int, block_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = get_alias(db, key_id, alias_id)
    sender_block_service.remove_block(db, alias, block_id)
    return {"status": "deleted"}


@router.post("/alias/{alias_id}/leak/dismiss", response_model=AliasResponse, dependencies=[Depends(require_key_header)])
def dismiss_leak(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    return _to_response(leak_service.dismiss(db, get_alias(db, key_id, alias_id)))
