from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.rate_limit import enforce_daily_limit, enforce_protection_limit
from app.core.security import get_current_key, get_current_key_id_str, is_token_request, require_key_header
from app.db.session import get_db
from app.models.key import Key
from app.schemas.base import RequestModel
from app.services import pgp_service

router = APIRouter(tags=["PGP"])


class PgpKeyRequest(RequestModel):
    public_key: str = Field(min_length=50, max_length=pgp_service.MAX_PUBLIC_KEY_BYTES)


class PgpOptionsRequest(RequestModel):
    enabled: Optional[bool] = None
    protect_headers: Optional[bool] = None


class PgpResponse(BaseModel):
    configured: bool
    enabled: bool
    protect_headers: bool = True
    fingerprint: Optional[str] = None
    user_ids: list[str] = []
    expires_at: Optional[datetime] = None


@router.get("/pgp", response_model=PgpResponse)
def status(key: Key = Depends(get_current_key), via_token: bool = Depends(is_token_request)):
    described = pgp_service.describe(key)
    return {**described, "user_ids": [], "fingerprint": None} if via_token else described


@router.put("/pgp", response_model=PgpResponse, dependencies=[Depends(require_key_header)])
def upload(body: PgpKeyRequest, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    return pgp_service.describe(pgp_service.set_public_key(db, key, body.public_key))


@router.patch("/pgp", response_model=PgpResponse, dependencies=[Depends(require_key_header)])
def update_options(body: PgpOptionsRequest, key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_daily_limit(key_id_str)
    return pgp_service.describe(pgp_service.set_options(db, key, body.enabled, body.protect_headers))


@router.delete("/pgp", response_model=PgpResponse, dependencies=[Depends(require_key_header)])
def remove(key: Key = Depends(get_current_key), key_id_str: str = Depends(get_current_key_id_str), db: Session = Depends(get_db)):
    enforce_protection_limit(key_id_str)
    return pgp_service.describe(pgp_service.remove_public_key(db, key))
