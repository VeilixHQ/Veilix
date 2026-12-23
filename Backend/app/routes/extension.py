from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Header
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.rate_limit import enforce_daily_limit, enforce_protection_limit, ip_limit
from app.core.security import bearer_token, get_current_key, get_current_key_id_str, require_key_header
from app.db.session import get_db
from app.models.key import Key
from app.schemas.base import RequestModel
from app.services import extension_service, notice_service
from app.services.api_token_service import hash_token

router = APIRouter(prefix="/extension", tags=["Extension"])


class ConnectRequest(RequestModel):
    token_hash: str = Field(pattern=r"^[0-9a-f]{64}$")
    name: str = Field(min_length=1, max_length=64)


class DeviceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    created_at: datetime
    last_used_on: Optional[date] = None


class DevicesResponse(BaseModel):
    limit: Optional[int]
    devices: list[DeviceResponse]


@router.get("/devices", response_model=DevicesResponse, dependencies=[Depends(require_key_header)])
def list_all(key: Key = Depends(get_current_key), db: Session = Depends(get_db)):
    return DevicesResponse(limit=extension_service.limit_of(key), devices=extension_service.list_devices(db, key))


@router.post("/devices", response_model=DeviceResponse, dependencies=[Depends(require_key_header)])
def connect(body: ConnectRequest, tasks: BackgroundTasks, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    device, added = extension_service.connect(db, key, body.token_hash, body.name)
    if added:
        notice_service.access_added(tasks, db, key, "extension")
    return device


@router.delete("/devices/{device_id}", dependencies=[Depends(require_key_header)])
def disconnect(device_id: int, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_protection_limit(key_id_str)
    extension_service.disconnect(db, key, device_id)
    return {"status": "deleted"}


@router.delete("/session", dependencies=[Depends(ip_limit("extension-session", 30, 3600))])
def close_session(authorization: str | None = Header(None), db: Session = Depends(get_db)):
    token = bearer_token(authorization)
    if token:
        extension_service.close_session(db, hash_token(token))
    return {"status": "deleted"}
