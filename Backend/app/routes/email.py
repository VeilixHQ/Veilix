import asyncio
import json
import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import FormData, UploadFile
from sqlalchemy.orm import Session

from app.core import config, mailgun, rate_limit
from app.core.limiter import rate_bucket
from app.db.session import get_db
from app.services import delivery_service, inbound_service, sender_auth, stalwart_service
from app.services.inbound_service import InboundMessage

logger = logging.getLogger("veilix.email")

router = APIRouter(tags=["Email"])

MAX_BODY_BYTES = 40 * 1024 * 1024
MAX_EVENT_BYTES = 1024 * 1024
MAX_FIELD_BYTES = 10 * 1024 * 1024
MAX_FORM_FILES = 50
SIGNATURE_FIELDS = ("timestamp", "token", "signature")
BAD_SIGNATURE_SCOPE = "webhook-bad-signature"
BAD_SIGNATURE_WINDOW = 3600
BUSY_RETRY_SECONDS = 120
DEFERRED_RETRY_SECONDS = 600
DELIVERED_STATUSES = ("forwarded", "replied")
FORM_SPOOL_BYTES = 128 * 1024 * 1024
MAX_CONCURRENT_FORMS = FORM_SPOOL_BYTES // MAX_BODY_BYTES

_form_slots = asyncio.Semaphore(MAX_CONCURRENT_FORMS)

MAX_HOOK_BYTES = 48 * 1024 * 1024
MAX_CONCURRENT_HOOKS = 2
HOOK_DISCARD = {"action": "discard"}
_hook_slots = asyncio.Semaphore(MAX_CONCURRENT_HOOKS)


def _capped(request: Request, limit: int) -> Request:
    received = 0

    async def receive():
        nonlocal received
        message = await request.receive()
        if message["type"] == "http.request":
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(status_code=413, detail="Message trop volumineux")
        return message

    return Request(request.scope, receive)


def _check_format(request: Request, limit: int, allow_json: bool) -> bool:
    content_type = request.headers.get("content-type", "")
    is_json = "application/json" in content_type
    if is_json and not allow_json:
        raise HTTPException(status_code=415, detail="Format non pris en charge")
    announced = request.headers.get("content-length", "")
    if announced.isdigit() and int(announced) > limit:
        raise HTTPException(status_code=413, detail="Message trop volumineux")
    return is_json


async def _read_payload(request: Request, limit: int, allow_json: bool) -> tuple[dict, list[UploadFile], FormData | None]:
    is_json = _check_format(request, limit, allow_json)
    capped = _capped(request, limit)
    if is_json:
        try:
            data = await capped.json()
        except ValueError:
            raise HTTPException(status_code=400, detail="Requete invalide")
        if not isinstance(data, dict):
            raise HTTPException(status_code=400, detail="Requete invalide")
        nested = data.get("signature")
        if isinstance(nested, dict):
            data = {**data, **nested}
        return data, [], None
    form = await capped.form(max_files=MAX_FORM_FILES, max_part_size=MAX_FIELD_BYTES)
    fields = {name: value for name, value in form.multi_items() if isinstance(value, str)}
    uploads = [value for _, value in form.multi_items() if isinstance(value, UploadFile)]
    return fields, uploads, form


async def _read_attachments(uploads: list[UploadFile]) -> list[tuple[str, bytes, str]]:
    attachments = []
    for index, upload in enumerate(uploads[:inbound_service.MAX_ATTACHMENTS], start=1):
        content = await upload.read()
        if content:
            attachments.append((upload.filename or f"piece-{index}", content, upload.content_type or "application/octet-stream"))
    return attachments


def _fingerprint(data: dict, uploads: list[UploadFile]) -> str:
    content = {name: value for name, value in data.items() if name not in SIGNATURE_FIELDS}
    attachments = [[upload.filename, upload.content_type, upload.size] for upload in uploads]
    return mailgun.content_fingerprint(json.dumps([content, attachments], sort_keys=True, ensure_ascii=False, default=str))


async def _claim(token: str, fingerprint: str) -> bool:
    if await run_in_threadpool(mailgun.claim_token, token, fingerprint):
        return True
    if await run_in_threadpool(mailgun.token_content_differs, token, fingerprint):
        logger.warning("Webhook Mailgun rejoué avec un contenu différent.")
        raise HTTPException(status_code=403, detail="Signature invalide")
    return False


async def _refuse_bad_signature(request: Request) -> None:
    address = rate_bucket(request)
    limit = config.WEBHOOK_BAD_SIGNATURES_PER_HOUR
    if not await run_in_threadpool(rate_limit.allow, BAD_SIGNATURE_SCOPE, address, limit, BAD_SIGNATURE_WINDOW):
        raise HTTPException(status_code=429, detail="Trop de requêtes. Réessayez plus tard.")
    raise HTTPException(status_code=403, detail="Signature invalide")


async def _authenticate(request: Request, data: dict) -> str:
    timestamp = str(data.get("timestamp") or "")
    token = str(data.get("token") or "")
    signature = str(data.get("signature") or "")
    if not mailgun.verify_signature(timestamp, token, signature):
        logger.warning("Signature Mailgun invalide.")
        await _refuse_bad_signature(request)
    return token


def _process_once(db: Session, message: InboundMessage) -> dict:
    key = message.dedupe_key
    if key:
        state = mailgun.claim_message(key)
        if state == mailgun.DONE:
            return {"status": "duplicate"}
        if state == mailgun.BUSY:
            raise inbound_service.Deferred()
    try:
        result = inbound_service.process(db, message)
    except inbound_service.Rejected:
        if key:
            mailgun.complete_message(key, "rejected")
        raise
    except BaseException:
        if key:
            mailgun.release_message(key)
        raise
    if key:
        if result["status"] in DELIVERED_STATUSES:
            mailgun.complete_message(key, result["status"])
        else:
            mailgun.release_message(key)
    return result


async def _receive(request: Request) -> tuple[str, InboundMessage]:
    data, uploads, form = await _read_payload(request, MAX_BODY_BYTES, allow_json=False)
    try:
        token = await _authenticate(request, data)
        if not await _claim(token, _fingerprint(data, uploads)):
            if await run_in_threadpool(mailgun.token_completed, token):
                logger.warning("Webhook Mailgun rejoue.")
                raise HTTPException(status_code=403, detail="Signature invalide")
            raise HTTPException(status_code=503, detail="Traitement en cours", headers={"Retry-After": str(BUSY_RETRY_SECONDS)})

        headers = sender_auth.parse_headers(data.get("message-headers"))
        message = InboundMessage(
            recipient=str(data.get("recipient") or ""),
            from_header=str(data.get("from") or ""),
            envelope_sender=str(data.get("sender") or ""),
            subject=str(data.get("subject") or ""),
            text=str(data.get("body-plain") or data.get("body") or ""),
            html=str(data.get("body-html") or ""),
            attachments=await _read_attachments(uploads),
            headers=headers,
        )
    finally:
        if form is not None:
            await form.close()
    message.dedupe_key = mailgun.message_key(
        sender_auth.message_id(headers) or str(data.get("Message-Id") or ""),
        inbound_service.normalize_address(message.recipient),
        inbound_service.sender_of(message),
        await run_in_threadpool(inbound_service.sender_verified, message),
    )
    return token, message


@router.post("/email/inbound")
async def inbound(request: Request, db: Session = Depends(get_db)):
    _check_format(request, MAX_BODY_BYTES, allow_json=False)
    if _form_slots.locked():
        logger.warning("Trop de messages en cours de lecture : message différé.")
        raise HTTPException(status_code=503, detail="Service occupé", headers={"Retry-After": str(BUSY_RETRY_SECONDS)})
    await _form_slots.acquire()
    try:
        token, message = await _receive(request)
    finally:
        _form_slots.release()

    try:
        result = await run_in_threadpool(_process_once, db, message)
    except inbound_service.Deferred:
        await run_in_threadpool(mailgun.release_token, token)
        logger.info("Message différé : limite de débit atteinte ou traitement concurrent.")
        raise HTTPException(status_code=503, detail="Message différé", headers={"Retry-After": str(DEFERRED_RETRY_SECONDS)})
    except inbound_service.Rejected:
        await run_in_threadpool(mailgun.complete_token, token)
        logger.error("Message abandonné : refus définitif du service d'envoi.")
        return JSONResponse(status_code=406, content={"status": "rejected"})
    except Exception as exc:
        await run_in_threadpool(mailgun.release_token, token)
        logger.error("Echec du traitement du message : %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Transfert impossible")
    await run_in_threadpool(mailgun.complete_token, token)
    return result


@router.post("/email/events")
async def events(request: Request, db: Session = Depends(get_db)):
    data, _, form = await _read_payload(request, MAX_EVENT_BYTES, allow_json=True)
    try:
        token = await _authenticate(request, data)
        event = data.get("event-data")
        if not isinstance(event, dict):
            raise HTTPException(status_code=400, detail="Requete invalide")
        if not await _claim(token, _fingerprint(data, [])):
            if await run_in_threadpool(mailgun.token_completed, token):
                return {"status": "duplicate"}
            raise HTTPException(status_code=503, detail="Traitement en cours", headers={"Retry-After": str(BUSY_RETRY_SECONDS)})
        try:
            result = await run_in_threadpool(delivery_service.handle_event, db, event)
        except Exception as exc:
            await run_in_threadpool(mailgun.release_token, token)
            logger.error("Echec du traitement de l'événement : %s", type(exc).__name__)
            raise HTTPException(status_code=502, detail="Traitement impossible")
        await run_in_threadpool(mailgun.complete_token, token)
        return result
    finally:
        if form is not None:
            await form.close()


async def _refuse_bad_secret(request: Request) -> None:
    address = rate_bucket(request)
    limit = config.WEBHOOK_BAD_SIGNATURES_PER_HOUR
    if not await run_in_threadpool(rate_limit.allow, BAD_SIGNATURE_SCOPE, address, limit, BAD_SIGNATURE_WINDOW):
        raise HTTPException(status_code=429, detail="Trop de requêtes. Réessayez plus tard.")
    raise HTTPException(status_code=401, detail="Secret invalide")


async def _read_hook(request: Request) -> stalwart_service.HookMessage:
    if "application/json" not in request.headers.get("content-type", ""):
        raise HTTPException(status_code=415, detail="Format non pris en charge")
    announced = request.headers.get("content-length", "")
    if announced.isdigit() and int(announced) > MAX_HOOK_BYTES:
        raise HTTPException(status_code=413, detail="Message trop volumineux")
    try:
        payload = await _capped(request, MAX_HOOK_BYTES).json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Requete invalide")
    try:
        return await run_in_threadpool(stalwart_service.parse_hook, payload)
    except ValueError:
        raise HTTPException(status_code=400, detail="Requete invalide")


def _hook_message(hook: stalwart_service.HookMessage, recipient: str) -> InboundMessage:
    verdicts = hook.verdicts
    headers = sender_auth.without_verdicts(hook.headers)
    if verdicts.trusted:
        headers = sender_auth.with_trusted_verdicts(headers, verdicts.spf, verdicts.dkim, verdicts.spam, verdicts.score)
    parsed = hook.parsed
    message = InboundMessage(
        recipient=recipient,
        from_header=parsed.from_header,
        envelope_sender=hook.envelope_sender,
        subject=parsed.subject,
        text=parsed.text,
        html=parsed.html,
        attachments=list(parsed.attachments),
        headers=headers,
        dmarc_domain=verdicts.dmarc_domain if verdicts.trusted and verdicts.dmarc == "pass" else None,
        trusted_verdicts=True,
        from_address=hook.from_address,
    )
    message.dedupe_key = mailgun.message_key(
        sender_auth.message_id(headers),
        inbound_service.normalize_address(recipient),
        inbound_service.sender_of(message),
        inbound_service.sender_verified(message),
    )
    return message


def _process_dsn(db: Session, hook: stalwart_service.HookMessage, recipient: str, token: str) -> dict:
    events = stalwart_service.dsn_events(hook.parsed.message, hook.raw, token)
    if not events:
        return {"status": "ignored"}
    key = mailgun.message_key(sender_auth.message_id(hook.headers), recipient, "dsn", False)
    state = mailgun.claim_message(key)
    if state == mailgun.DONE:
        return {"status": "duplicate"}
    if state == mailgun.BUSY:
        raise inbound_service.Deferred()
    try:
        for event in events:
            delivery_service.handle_event(db, event)
    except BaseException:
        mailgun.release_message(key)
        raise
    mailgun.complete_message(key, "dsn")
    return {"status": "dsn"}


def _process_recipient(db: Session, hook: stalwart_service.HookMessage, recipient: str) -> dict:
    token = stalwart_service.bounce_token(recipient)
    if token is not None:
        if not token:
            logger.info("Message adressé à l'adresse de rebond sans jeton : ignoré.")
            return {"status": "ignored"}
        return _process_dsn(db, hook, recipient, token)
    if not hook.envelope_sender and hook.parsed.message.get_content_type() == "multipart/report":
        logger.info("Avis de non-remise adressé à un alias : ignoré.")
        return {"status": "ignored"}
    return _process_once(db, _hook_message(hook, recipient))


@router.post("/email/inbound/stalwart")
async def stalwart_inbound(request: Request, db: Session = Depends(get_db)):
    if config.EMAIL_PROVIDER != "stalwart":
        raise HTTPException(status_code=404, detail="Not Found")
    if not stalwart_service.authorized(request.headers.get("authorization")):
        logger.warning("Secret du hook Stalwart invalide.")
        await _refuse_bad_secret(request)
    if _hook_slots.locked():
        logger.warning("Trop de messages Stalwart en cours de traitement : message différé.")
        raise HTTPException(status_code=503, detail="Service occupé", headers={"Retry-After": str(BUSY_RETRY_SECONDS)})
    async with _hook_slots:
        hook = await _read_hook(request)
        deferred = False
        for recipient in dict.fromkeys(hook.recipients):
            try:
                await run_in_threadpool(_process_recipient, db, hook, recipient)
            except inbound_service.Deferred:
                deferred = True
                logger.info("Message différé : limite de débit atteinte ou traitement concurrent.")
            except inbound_service.Rejected:
                logger.error("Message abandonné : refus définitif du service d'envoi.")
            except Exception as exc:
                deferred = True
                db.rollback()
                logger.error("Echec du traitement du message : %s", type(exc).__name__)
    if deferred:
        raise HTTPException(status_code=503, detail="Message différé", headers={"Retry-After": str(DEFERRED_RETRY_SECONDS)})
    return HOOK_DISCARD
