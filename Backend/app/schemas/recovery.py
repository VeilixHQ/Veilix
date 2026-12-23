from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator

from app.schemas.base import RequestModel

LOOKUP_PATTERN = r"^[A-Za-z0-9_-]{16,512}$"
SEALED_PATTERN = r"^vrk1:[A-Za-z0-9_-]{40,1024}$"
B64URL_PATTERN = r"^[A-Za-z0-9_-]+$"


class RecoveryCreate(RequestModel):
    kind: Literal["passkey", "file"]
    lookup_id: str = Field(pattern=LOOKUP_PATTERN)
    sealed_secret: str = Field(pattern=SEALED_PATTERN)
    label: Optional[str] = Field(default=None, max_length=64)
    public_key: Optional[str] = Field(default=None, pattern=B64URL_PATTERN, max_length=1024)
    public_key_alg: Optional[int] = Field(default=None, ge=-65535, le=65535)

    @model_validator(mode="after")
    def _public_key_for_passkeys_only(self):
        if self.kind != "passkey" and (self.public_key is not None or self.public_key_alg is not None):
            raise ValueError("public_key est réservé aux passkeys")
        return self


class RecoveryResponse(BaseModel):
    id: int
    kind: str
    label: Optional[str] = None
    created_at: datetime
    last_used_at: Optional[datetime] = None
    needs_renewal: bool = False
    renewal_deadline: Optional[datetime] = None


class ChallengeResponse(BaseModel):
    challenge: str
    expires_in: int


class UnlockRequest(RequestModel):
    lookup_id: str = Field(pattern=LOOKUP_PATTERN)
    client_data_json: Optional[str] = Field(default=None, pattern=B64URL_PATTERN, max_length=4096)
    authenticator_data: Optional[str] = Field(default=None, pattern=B64URL_PATTERN, max_length=4096)
    signature: Optional[str] = Field(default=None, pattern=B64URL_PATTERN, max_length=1024)


class UnlockResponse(BaseModel):
    kind: str
    sealed_secret: str
