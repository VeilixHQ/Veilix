from datetime import datetime
from typing import Optional

from pydantic import BaseModel, EmailStr, Field

from app.schemas.base import RequestModel


class AddDomainRequest(RequestModel):
    domain: str = Field(min_length=3, max_length=253)


class CatchAllRequest(RequestModel):
    enabled: bool
    destination_email: Optional[EmailStr] = None


class DnsRecord(BaseModel):
    type: str
    name: str
    value: str
    priority: Optional[int] = None
    purpose: str


class DomainResponse(BaseModel):
    id: int
    domain: str
    verified: bool
    verified_at: Optional[datetime] = None
    last_checked_at: Optional[datetime] = None
    dns_failing: bool = False
    catch_all: bool
    catch_all_destination: Optional[str] = None
    aliases: int
    records: list[DnsRecord]


class DomainCheckResponse(DomainResponse):
    ownership: bool
    receiving: bool
    sending: bool = True
    lookup_failed: bool
