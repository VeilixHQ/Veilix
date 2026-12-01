from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from app.db.session import get_db
from app.core.security import get_current_key_id, get_current_key_id_str
from app.core.rate_limit import enforce_daily_limit
from sqlalchemy.orm import object_session
from app.core.encryption import is_encrypted
from app.core.envelope import unseal
from app.models.alias import Alias
from app.schemas.alias import AliasResponse, BlockedSenderResponse, BlockSenderRequest, CreateAliasRequest, UpdateAliasRequest
from app.services.alias_service import create_alias, get_alias, list_aliases, disable_alias, enable_alias, delete_alias
from app.services.destination_service import default_destination, destination_by_id, request_confirmation, set_default
from app.services import leak_service, sender_block_service

router = APIRouter(tags=["Alias"])

def _destination_of(alias: Alias) -> str:
    stored = alias.destination_email
    return unseal(object_session(alias), alias.key_id, stored, alias.key_version) if stored and is_encrypted(stored) else stored

def _to_response(alias: Alias, confirmation_sent: bool | None = None) -> AliasResponse:
    return AliasResponse(
        id=alias.id,
        alias_email=alias.alias_email,
        destination_email=_destination_of(alias),
        label=alias.label,
        status=alias.status,
        domain_id=alias.domain_id,
        forwarded_count=alias.forwarded_count or 0,
        blocked_count=alias.blocked_count or 0,
        leak_detected_at=alias.leak_detected_at,
        confirmation_sent=confirmation_sent,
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
def create(body: CreateAliasRequest, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    had_default = default_destination(db, key_id) is not None
    if body.destination_email:
        destination = str(body.destination_email)
    elif body.destination_id:
        destination = destination_by_id(db, key_id, body.destination_id)
    else:
        destination = default_destination(db, key_id)
        if not destination:
            raise HTTPException(status_code=400, detail="NO_DESTINATION")
    alias = create_alias(db, key_id, destination, body.label, body.domain_id, body.local_part)
    confirmation_sent = _send_confirmation_if_pending(db, key_id, alias)
    if not had_default:
        set_default(db, key_id, alias.email_hmac)
    return _to_response(alias, confirmation_sent)

@router.get("/alias", response_model=list[AliasResponse])
def list_all(key_id: int = Depends(get_current_key_id), db: Session = Depends(get_db)):
    return [_to_response(alias) for alias in list_aliases(db, key_id)]

@router.patch("/alias/{alias_id}/disable", response_model=AliasResponse)
def disable(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    return _to_response(disable_alias(db, key_id, alias_id))

@router.patch("/alias/{alias_id}/enable", response_model=AliasResponse)
def enable(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = enable_alias(db, key_id, alias_id)
    confirmation_sent = _send_confirmation_if_pending(db, key_id, alias)
    return _to_response(alias, confirmation_sent)

@router.post("/alias/{alias_id}/resend-confirmation")
def resend_confirmation(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = get_alias(db, key_id, alias_id)
    if alias.status != "pending":
        raise HTTPException(status_code=400, detail="Cet alias n'est pas en attente de confirmation.")
    request_confirmation(db, key_id, _destination_of(alias), alias.email_hmac)
    return {"status": "sent"}

@router.patch("/alias/{alias_id}", response_model=AliasResponse)
def update(alias_id: int, body: UpdateAliasRequest, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    alias = get_alias(db, key_id, alias_id)
    alias.label = (body.label or "").strip() or None
    db.commit()
    db.refresh(alias)
    return _to_response(alias)

@router.delete("/alias/{alias_id}")
def remove(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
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


@router.post("/alias/{alias_id}/leak/dismiss", response_model=AliasResponse)
def dismiss_leak(alias_id: int, key_id: int = Depends(get_current_key_id), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    return _to_response(leak_service.dismiss(db, get_alias(db, key_id, alias_id)))
