from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field

LOOKUP_PATTERN = r"^[A-Za-z0-9_-]{16,512}$"
SEALED_PATTERN = r"^vrk1:[A-Za-z0-9_-]{40,1024}$"


class RecoveryCreate(BaseModel):
    kind: Literal["passkey", "file"]
    lookup_id: str = Field(pattern=LOOKUP_PATTERN)
    sealed_secret: str = Field(pattern=SEALED_PATTERN)
    label: Optional[str] = Field(default=None, max_length=64)


class RecoveryResponse(BaseModel):
    id: int
    kind: str
    label: Optional[str] = None
    created_at: datetime
    last_used_at: Optional[datetime] = None


class UnlockRequest(BaseModel):
    lookup_id: str = Field(pattern=LOOKUP_PATTERN)


class UnlockResponse(BaseModel):
    kind: str
    sealed_secret: str
