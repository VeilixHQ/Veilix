from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.schemas.base import RequestModel
from app.services import action_service, move_service, notice_service

router = APIRouter(tags=["Actions depuis l'e-mail"])


class ActionRequest(RequestModel):
    token: str = Field(min_length=10, max_length=600)


class ActionResponse(BaseModel):
    kind: str
    alias_email: str
    sender: Optional[str] = None
    done: bool
    count: Optional[int] = None
    destination: Optional[str] = None


@router.post("/action/preview", response_model=ActionResponse, response_model_exclude_unset=True, dependencies=[Depends(ip_limit("action-preview", 60, 3600))])
def preview(body: ActionRequest, db: Session = Depends(get_db)):
    if move_service.is_undo(body.token):
        return ActionResponse(**move_service.preview(db, body.token))
    return ActionResponse(**action_service.preview(db, body.token))


@router.post("/action/apply", response_model=ActionResponse, response_model_exclude_unset=True, dependencies=[Depends(ip_limit("action-apply", 30, 3600))])
def apply(body: ActionRequest, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if move_service.is_undo(body.token):
        result, move = move_service.undo(db, body.token)
        if move:
            notice_service.move_undone(tasks, db, move, result["destination"], result["count"])
        return ActionResponse(**result)
    return ActionResponse(**action_service.apply(db, body.token))
