from fastapi import APIRouter, BackgroundTasks, Depends, Response
from sqlalchemy.orm import Session

from app.core.rate_limit import ip_limit
from app.core.security import get_current_key, require_key_header
from app.db.session import get_db
from app.models.key import Key
from app.routes.beta import get_existing_key
from app.schemas.recovery import ChallengeResponse, RecoveryCreate, RecoveryResponse, UnlockRequest, UnlockResponse
from app.services import notice_service, recovery_service

router = APIRouter(tags=["Recovery"])


def _response(record) -> RecoveryResponse:
    return RecoveryResponse(id=record.id, kind=record.kind, label=record.label, created_at=record.created_at, last_used_at=record.last_used_at, needs_renewal=recovery_service.needs_renewal(record), renewal_deadline=recovery_service.renewal_deadline(record))


@router.get("/recovery", response_model=list[RecoveryResponse], dependencies=[Depends(require_key_header), Depends(ip_limit("recovery-list", 60, 60))])
def list_methods(key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    return [_response(record) for record in recovery_service.list_methods(db, key)]


@router.post("/recovery", response_model=RecoveryResponse, status_code=201, dependencies=[Depends(require_key_header), Depends(ip_limit("recovery-add", 20, 3600))])
def add_method(body: RecoveryCreate, tasks: BackgroundTasks, key: Key = Depends(get_current_key), db: Session = Depends(get_db)):
    record = recovery_service.add_method(db, key, body)
    notice_service.access_added(tasks, db, key, record.kind)
    return _response(record)


@router.delete("/recovery/{method_id}", status_code=204, dependencies=[Depends(require_key_header), Depends(ip_limit("recovery-remove", 30, 3600))])
def remove_method(method_id: int, key: Key = Depends(get_existing_key), db: Session = Depends(get_db)):
    recovery_service.remove_method(db, key, method_id)
    return Response(status_code=204)


@router.post("/recovery/challenge", response_model=ChallengeResponse, dependencies=[Depends(ip_limit("recovery-challenge", 60, 3600))])
def challenge(db: Session = Depends(get_db)):
    value, lifetime = recovery_service.issue_challenge(db)
    return ChallengeResponse(challenge=value, expires_in=lifetime)


@router.post("/recovery/unlock", response_model=UnlockResponse, dependencies=[Depends(ip_limit("recovery-unlock", 20, 3600))])
def unlock(body: UnlockRequest, db: Session = Depends(get_db)):
    record = recovery_service.unlock(db, body)
    return UnlockResponse(kind=record.kind, sealed_secret=record.sealed_secret)
