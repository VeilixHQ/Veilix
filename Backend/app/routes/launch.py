from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Request
from pydantic import EmailStr, Field
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.limiter import rate_bucket
from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.schemas.base import RequestModel
from app.services import acquisition_service, launch_service

router = APIRouter(tags=["Lancement"])


class LaunchSignupRequest(RequestModel):
    email: EmailStr
    consent: bool
    website: Optional[str] = Field(default=None, max_length=200)
    channel: Optional[str] = Field(default=None, max_length=40)


class LaunchLeaveRequest(RequestModel):
    token: str = Field(min_length=3, max_length=100)


@router.post("/launch/signup", status_code=202, dependencies=[Depends(ip_limit("launch-signup", 5, 3600))])
def signup(body: LaunchSignupRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if body.website:
        return {"status": "ok"}
    rate_limit.hit("launch-signup-day", rate_bucket(request), config.BETA_SIGNUP_PER_IP_PER_DAY, 24 * 3600, "Trop de requêtes. Réessayez plus tard.")
    reservation = rate_limit.reserve_or_refuse("launch-signup-global", "all", config.BETA_SIGNUP_GLOBAL_PER_HOUR, 3600, "Trop de demandes en ce moment. Réessayez dans une heure.")
    queued = False
    try:
        queued = launch_service.signup(db, str(body.email), body.consent, tasks)
    finally:
        if not queued:
            rate_limit.release([reservation])
    if queued:
        acquisition_service.record_safely(db, "waitlist", body.channel)
    return {"status": "ok"}


@router.post("/launch/confirm", dependencies=[Depends(ip_limit("launch-confirm", 20, 3600))])
def confirm(body: LaunchLeaveRequest, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if not launch_service.confirm(db, body.token, tasks):
        raise HTTPException(status_code=404, detail="Lien de confirmation invalide ou expiré. / Invalid or expired confirmation link.")
    return {"status": "ok"}


@router.post("/launch/leave/{token}", dependencies=[Depends(ip_limit("launch-leave", 20, 3600))])
def leave_one_click(token: str = Path(min_length=3, max_length=100), db: Session = Depends(get_db)):
    launch_service.leave(db, token)
    return {"status": "ok"}


@router.post("/launch/leave", dependencies=[Depends(ip_limit("launch-leave", 20, 3600))])
def leave(body: LaunchLeaveRequest, db: Session = Depends(get_db)):
    if not launch_service.leave(db, body.token):
        raise HTTPException(status_code=404, detail="Lien de désinscription invalide ou déjà utilisé.")
    return {"status": "ok"}
