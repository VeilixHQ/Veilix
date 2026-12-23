from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool
from typing import Annotated, Optional
from datetime import datetime

from app.schemas.base import RequestModel
from app.services.site_service import MAX_SITES

class CreateAliasRequest(RequestModel):
    destination_email: Optional[EmailStr] = None
    destination_id: Optional[str] = Field(default=None, max_length=128)
    label: Optional[str] = Field(default=None, max_length=64)
    domain_id: Optional[int] = None
    local_part: Optional[str] = Field(default=None, max_length=64)
    short: StrictBool = False
    site: Optional[str] = Field(default=None, max_length=253)

class AliasResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    alias_email: str
    destination_email: str
    label: Optional[str]
    status: str
    domain_id: Optional[int] = None
    forwarded_count: int = 0
    blocked_count: int = 0
    undelivered_count: int = 0
    leak_detected_at: Optional[datetime] = None
    confirmation_sent: Optional[bool] = None
    sites: list[str] = []
    created_at: Optional[datetime] = None

class UpdateAliasRequest(RequestModel):
    label: Optional[str] = Field(default=None, max_length=64)

class AliasSitesRequest(RequestModel):
    sites: list[Annotated[str, Field(min_length=1, max_length=253)]] = Field(max_length=MAX_SITES)

class MoveAliasRequest(RequestModel):
    destination_id: str = Field(min_length=1, max_length=128)

class BlockSenderRequest(RequestModel):
    sender: str = Field(min_length=3, max_length=320)

class BlockedSenderResponse(BaseModel):
    id: int
    sender: str
    blocked_count: int
    created_at: datetime