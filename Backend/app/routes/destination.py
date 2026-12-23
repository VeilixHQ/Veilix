from datetime import datetime
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.orm import Session

from app.core.rate_limit import enforce_daily_limit, enforce_protection_limit, ip_limit
from app.core.security import get_current_key, get_current_key_id_str, require_key_header
from app.db.session import get_db
from app.models.key import Key
from app.plans import destination_limit, get_effective_plan
from app.schemas.base import RequestModel
from app.schemas.destination import ConfirmDestinationRequest, ConfirmDestinationResponse
from app.services import destination_service, notice_service
from app.services.destination_service import confirm_destination

router = APIRouter(tags=["Destination"])


class DestinationResponse(BaseModel):
    id: str
    email: str
    verified: bool
    is_default: bool
    aliases: int
    created_at: Optional[datetime] = None


class AddDestinationRequest(RequestModel):
    email: EmailStr


class MoveAliasesRequest(RequestModel):
    to: str = Field(min_length=1, max_length=128)


@router.post("/destination/confirm", response_model=ConfirmDestinationResponse, dependencies=[Depends(ip_limit("confirm", 30, 3600))])
def confirm(body: ConfirmDestinationRequest, db: Session = Depends(get_db)):
    activated = confirm_destination(db, body.token)
    return ConfirmDestinationResponse(status="confirmed", activated_aliases=activated)


@router.get("/destinations", response_model=list[DestinationResponse], dependencies=[Depends(require_key_header)])
def list_all(key: Key = Depends(get_current_key), db: Session = Depends(get_db)):
    return [DestinationResponse(**item) for item in destination_service.list_destinations(db, key.id)]


@router.post("/destinations", response_model=list[DestinationResponse], dependencies=[Depends(require_key_header)])
def add(body: AddDestinationRequest, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    plan = get_effective_plan(key.key_id, key.plan, key.is_admin)
    destination_service.add_destination(db, key.id, str(body.email), destination_limit(plan))
    return list_all(key, db)


@router.post("/destinations/{destination_id}/default", response_model=list[DestinationResponse], dependencies=[Depends(require_key_header)])
def make_default(destination_id: str, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    destination_service.set_default(db, key.id, destination_service.resolve_id(db, key.id, destination_id))
    return list_all(key, db)


@router.post("/destinations/{destination_id}/move", response_model=list[DestinationResponse], dependencies=[Depends(require_key_header)])
def move(destination_id: str, body: MoveAliasesRequest, tasks: BackgroundTasks, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    source = destination_service.destination_by_id(db, key.id, destination_id)
    target = destination_service.destination_by_id(db, key.id, body.to)
    addresses = notice_service.recipients(db, key)
    moved, record = destination_service.move_all(db, key.id, destination_service.resolve_id(db, key.id, destination_id), destination_service.resolve_id(db, key.id, body.to))
    if record:
        notice_service.aliases_moved(tasks, db, key, addresses, record, source, target, moved)
    return list_all(key, db)


@router.post("/destinations/{destination_id}/resend", dependencies=[Depends(require_key_header)])
def resend(destination_id: str, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    destination_service.resend(db, key.id, destination_service.resolve_id(db, key.id, destination_id))
    return {"status": "sent"}


@router.delete("/destinations/{destination_id}", response_model=list[DestinationResponse], dependencies=[Depends(require_key_header)])
def remove(destination_id: str, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_protection_limit(key_id_str)
    destination_service.remove_destination(db, key.id, destination_service.resolve_id(db, key.id, destination_id))
    return list_all(key, db)
