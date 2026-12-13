import base64
import binascii
import hmac
import json

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core import config
from app.db.session import get_db
from app.services import recipient_service, smtp_inbound

router = APIRouter(include_in_schema=False)

MAX_BODY_BYTES = 64 * 1024


def _authorized(header: str) -> bool:
    secret = config.STALWART_INBOUND_SECRET
    scheme, _, value = (header or "").partition(" ")
    if not secret or scheme.lower() != "basic":
        return False
    try:
        login, _, password = base64.b64decode(value.strip(), validate=True).decode().partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return False
    login_ok = hmac.compare_digest(login.encode(), smtp_inbound.AUTH_USER.encode())
    password_ok = hmac.compare_digest(password.encode(), secret.encode())
    return login_ok and password_ok


def _recipient(payload) -> str:
    if not isinstance(payload, dict):
        return ""
    envelope = payload.get("envelope")
    recipients = envelope.get("to") if isinstance(envelope, dict) else None
    if not isinstance(recipients, list) or not recipients or not isinstance(recipients[-1], dict):
        return ""
    address = recipients[-1].get("address")
    return address if isinstance(address, str) else ""


@router.post("/email/inbound/stalwart/rcpt")
async def rcpt(request: Request, db: Session = Depends(get_db)):
    if config.EMAIL_PROVIDER != "stalwart" or not _authorized(request.headers.get("authorization", "")):
        raise HTTPException(status_code=404)
    body = await request.body()
    if len(body) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413)
    try:
        payload = json.loads(body)
    except ValueError:
        raise HTTPException(status_code=400)
    decision = await run_in_threadpool(recipient_service.decide, db, _recipient(payload))
    if decision.accept:
        return {"action": "accept"}
    return {"action": "reject", "response": {"status": decision.status, "enhanced_status": decision.enhanced, "message": decision.message}}
