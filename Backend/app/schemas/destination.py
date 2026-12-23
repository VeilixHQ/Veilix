from pydantic import BaseModel, Field

from app.schemas.base import RequestModel

class ConfirmDestinationRequest(RequestModel):
    token: str = Field(min_length=20, max_length=200)

class ConfirmDestinationResponse(BaseModel):
    status: str
    activated_aliases: int
