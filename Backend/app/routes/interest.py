from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Request
from sqlalchemy.orm import Session

from app.core import config, rate_limit
from app.core.limiter import rate_bucket
from app.core.rate_limit import ip_limit
from app.db.session import get_db
from app.routes.launch import LaunchLeaveRequest, LaunchSignupRequest
from app.services import interest_service

router = APIRouter(prefix="/interest", tags=["Pas encore décidé"])


@router.post("/signup", status_code=202, dependencies=[Depends(ip_limit("interest-signup", 5, 3600))])
def signup(body: LaunchSignupRequest, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if body.website:
        return {"status": "ok"}
    rate_limit.hit("interest-signup-day", rate_bucket(request), config.BETA_SIGNUP_PER_IP_PER_DAY, 24 * 3600, "Trop de requêtes. Réessayez plus tard.")
    reservation = rate_limit.reserve_or_refuse("interest-signup-global", "all", config.BETA_SIGNUP_GLOBAL_PER_HOUR, 3600, "Trop de demandes en ce moment. Réessayez dans une heure.")
    queued = False
    try:
        queued = interest_service.signup(db, str(body.email), body.consent, tasks)
    finally:
        if not queued:
            rate_limit.release([reservation])
    return {"status": "ok"}


@router.post("/confirm", dependencies=[Depends(ip_limit("interest-confirm", 20, 3600))])
def confirm(body: LaunchLeaveRequest, db: Session = Depends(get_db)):
    if not interest_service.confirm(db, body.token):
        raise HTTPException(status_code=404, detail="Lien de confirmation invalide ou expiré. / Invalid or expired confirmation link.")
    return {"status": "ok"}


@router.post("/leave/{token}", dependencies=[Depends(ip_limit("interest-leave", 20, 3600))])
def leave_one_click(token: str = Path(min_length=3, max_length=100), db: Session = Depends(get_db)):
    interest_service.leave(db, token)
    return {"status": "ok"}


@router.post("/leave", dependencies=[Depends(ip_limit("interest-leave", 20, 3600))])
def leave(body: LaunchLeaveRequest, db: Session = Depends(get_db)):
    if not interest_service.leave(db, body.token):
        raise HTTPException(status_code=404, detail="Lien de désinscription invalide ou déjà utilisé.")
    return {"status": "ok"}
