from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.services import action_service

router = APIRouter(tags=["Actions depuis l'e-mail"])


class ActionRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200)


class ActionResponse(BaseModel):
    kind: str
    alias_email: str
    sender: Optional[str] = None
    done: bool


@router.post("/action/preview", response_model=ActionResponse, dependencies=[Depends(ip_limit("action-preview", 60, 3600))])
def preview(body: ActionRequest, db: Session = Depends(get_db)):
    return ActionResponse(**action_service.preview(db, body.token))


@router.post("/action/apply", response_model=ActionResponse, dependencies=[Depends(ip_limit("action-apply", 30, 3600))])
def apply(body: ActionRequest, db: Session = Depends(get_db)):
    return ActionResponse(**action_service.apply(db, body.token))
