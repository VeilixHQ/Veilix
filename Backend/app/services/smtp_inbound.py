import asyncio
import hashlib
import hmac
import logging
import threading
import time
import warnings
from contextlib import contextmanager

from aiosmtpd.smtp import SMTP, AuthResult, LoginPassword, syntax
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core import config, dedupe, delivery_timing, rate_limit, supervision
from app.db.session import SessionLocal
from app.services import delivery_service, email_service, inbound_service, mime_service, privacy, relay_service, sender_auth, stalwart_service
from app.services.inbound_service import InboundMessage

logger = logging.getLogger("veilix.smtp")
logging.getLogger("mail.log").setLevel(logging.CRITICAL)
warnings.filterwarnings("ignore", message="Requiring AUTH while not requiring TLS")

MAX_MESSAGE_BYTES = 41 * 1024 * 1024
COST_PER_BYTE = 11
COST_PER_LINE = 64
MEMORY_BUDGET_BYTES = config.STALWART_INBOUND_MEMORY_MB * 1024 * 1024
RESERVATION_STEP_BYTES = 1024 * 1024
READ_LIMIT_BYTES = 64 * 1024
YIELD_EVERY_LINES = 4096
MAX_CONNECTIONS = 16
MAX_RECIPIENTS = 100
IDLE_TIMEOUT_SECONDS = 300
AUTH_USER = "stalwart"
ATTEMPT_SCOPE = "inbound-attempt"
MAX_INTERRUPTED_ATTEMPTS = 3
ATTEMPT_WINDOW_SECONDS = 2 * 24 * 3600
RESUMED = threading.Lock()
RESUMED_WAIT_SECONDS = 60
GREETING_HOSTNAME = "veilix-api"
GREETING_IDENT = "Veilix"

ACCEPTED = "250 2.0.0 Message accepte"
DEFERRED = "451 4.3.0 Traitement differe, nouvel essai plus tard"
OVER_BUDGET = "452 4.3.1 Capacite atteinte, nouvel essai plus tard"
TOO_MANY_RECIPIENTS = "452 4.5.3 Trop de destinataires"
TOO_BIG = "552 5.3.4 Message trop volumineux"
TOO_COMPLEX = "552 5.3.4 Message trop complexe"
TOO_MANY_CONNECTIONS = b"421 4.3.2 Trop de connexions, nouvel essai plus tard\r\n"


class _Budget:
    def __init__(self) -> None:
        self.used = 0
        self.waiting = 0
        self.connections = 0
        self._changed = threading.Condition()

    def reserve(self, size: int) -> bool:
        return self.resize(0, size)

    def resize(self, reserved: int, cost: int) -> bool:
        with self._changed:
            others = max(0, self.used - reserved)
            if others and others + cost > MEMORY_BUDGET_BYTES:
                return False
            self.used = others + cost
            self._changed.notify_all()
            return True

    def release(self, size: int) -> None:
        with self._changed:
            self.used = max(0, self.used - size)
            self._changed.notify_all()

    def borrow(self, held: int, size: int, seconds: float) -> bool:
        with self._changed:
            def free() -> bool:
                return self.used <= held or self.used + size <= MEMORY_BUDGET_BYTES

            self.waiting += held
            try:
                self._changed.wait_for(lambda: free() or self.waiting >= self.used, seconds)
                granted = free()
                if granted:
                    self.used += size
                return granted
            finally:
                self.waiting -= held


    @contextmanager
    def idle(self, held: int):
        with self._changed:
            self.waiting += held
            self._changed.notify_all()
        try:
            yield
        finally:
            with self._changed:
                self.waiting -= held


class _Lender:
    def __init__(self, budget: _Budget, held: int) -> None:
        self.budget = budget
        self.held = held

    def borrow(self, size: int, seconds: float) -> bool:
        return self.budget.borrow(self.held, size, seconds)

    def idle(self):
        return self.budget.idle(self.held)

    def give_back(self, size: int) -> None:
        self.budget.release(size)


def _deliver_within(lender: _Lender, envelope_sender: str, recipients: list[str], raw: bytes) -> bool:
    token = privacy.MEMORY.set(lender)
    try:
        return deliver(envelope_sender, recipients, raw)
    finally:
        privacy.MEMORY.reset(token)


def _cost(size: int, lines: int) -> int:
    return size * COST_PER_BYTE + lines * COST_PER_LINE


def _breaks(content: bytes) -> int:
    return content.count(b"\n") + content.count(b"\r") - content.count(b"\r\n")


def _declared_size(mail_options: list[str]) -> int:
    for option in mail_options:
        name, _, value = option.partition("=")
        if name.upper() == "SIZE" and value.isdigit():
            return min(int(value), MAX_MESSAGE_BYTES)
    return MAX_MESSAGE_BYTES


def _authenticate(server, session, envelope, mechanism, auth_data) -> AuthResult:
    secret = config.STALWART_INBOUND_SECRET
    if not isinstance(auth_data, LoginPassword) or not secret:
        logger.warning("Authentification de Stalwart refusée sur la réception interne.")
        return AuthResult(success=False, handled=False)
    login_ok = hmac.compare_digest(auth_data.login, AUTH_USER.encode())
    password_ok = hmac.compare_digest(auth_data.password, secret.encode())
    if not (login_ok and password_ok):
        logger.warning("Authentification de Stalwart refusée sur la réception interne.")
    return AuthResult(success=login_ok and password_ok, handled=False)


def _identity(delivery: stalwart_service.Delivery) -> str:
    return sender_auth.message_id(delivery.headers) or f"empreinte:{hashlib.sha256(delivery.raw).hexdigest()}"


def _delivery_message(delivery: stalwart_service.Delivery, recipient: str) -> InboundMessage:
    verdicts = delivery.verdicts
    headers = sender_auth.without_verdicts(delivery.headers)
    if verdicts.trusted:
        headers = sender_auth.with_trusted_verdicts(headers, verdicts.spf, verdicts.dkim, verdicts.spam, verdicts.score)
        headers = sender_auth.with_trusted_signatures(headers, verdicts.dkim_domains)
    parsed = delivery.parsed
    message = InboundMessage(
        recipient=recipient,
        from_header=parsed.from_header,
        envelope_sender=delivery.envelope_sender,
        subject=parsed.subject,
        text=parsed.text,
        html=parsed.html,
        cut=parsed.cut,
        attachments=list(parsed.attachments),
        headers=headers,
        dmarc_domain=verdicts.dmarc_domain if verdicts.trusted and verdicts.dmarc == "pass" else None,
        dmarc_failed=verdicts.trusted and verdicts.dmarc == "fail",
        trusted_verdicts=True,
        from_address=delivery.from_address,
        encrypted=parsed.encrypted,
    )
    message.dedupe_key = dedupe.message_key(
        _identity(delivery),
        inbound_service.normalize_address(recipient),
        inbound_service.sender_of(message),
        inbound_service.sender_verified(message),
    )
    return message


def _recover(db: Session, recipient: str, origin: str, message_id: str, resendable: bool) -> None:
    found = relay_service.find(db, message_id, recipient)
    if found is not None and not resendable:
        relay_service.forget(db, found[0])
        logger.warning("Message refusé par le relais pour une raison autre que son format : titulaire prévenu.")
        delivery_service.content_refused(db, origin, recipient)
        return
    if found is not None:
        lookup, mime = found
        alias = delivery_service.origin_alias(db, inbound_service.normalize_address(origin))
        try:
            stalwart_service.resend_direct(recipient, mime, alias.alias_email if alias else "")
        except stalwart_service.SendRejected:
            relay_service.forget(db, lookup)
        except stalwart_service.SendError:
            raise inbound_service.Deferred()
        else:
            relay_service.forget(db, lookup)
            logger.info("Message refusé par le relais : renvoyé par l'envoi direct.")
            return
    logger.warning("Message refusé par le relais et non renvoyable : titulaire prévenu.")
    delivery_service.content_refused(db, origin, recipient)


def _process_dsn(db: Session, delivery: stalwart_service.Delivery, recipient: str, token: str) -> dict:
    direct = stalwart_service.direct_bounce(recipient)
    if delivery.envelope_sender:
        logger.info("Avis de non-remise avec une enveloppe d'expéditeur non vide : ignoré.")
        return {"status": "ignored"}
    if stalwart_service.forged_report(delivery):
        logger.warning("Avis de non-remise à notre nom reçu de l'extérieur : ignoré.")
        return {"status": "ignored"}
    events = stalwart_service.dsn_events(delivery.parsed.message, delivery.raw, token, direct)
    refusals = [] if direct else stalwart_service.relay_refusals(delivery.parsed.message, delivery.raw, token)
    delivered = stalwart_service.relay_deliveries(delivery.parsed.message, delivery.raw, token)
    if delivered and not direct:
        relay_service.forget_delivered(db, [(failed, message_id) for failed, message_id, _ in delivered])
    for confirmed in (False, True):
        reached = [address for address, _, final in delivered if (direct or final) is confirmed]
        if reached:
            delivery_service.note_deliveries(db, reached, confirmed)
    if not events and not refusals:
        return {"status": "delivered" if delivered else "ignored"}
    key = dedupe.message_key(_identity(delivery), recipient, "dsn", False)
    state = dedupe.claim_message(key, stalwart_service.dsn_origin(delivery.parsed.message, delivery.raw))
    if state == dedupe.DONE:
        return {"status": "duplicate"}
    if state == dedupe.BUSY:
        raise inbound_service.Deferred()
    try:
        for failed, origin, message_id, resendable in refusals:
            _recover(db, failed, origin, message_id, resendable)
        for event in events:
            delivery_service.handle_event(db, event)
    except BaseException:
        dedupe.release_message(key)
        raise
    dedupe.complete_message(key, "dsn")
    return {"status": "dsn"}


def _process_role(raw: bytes, recipient: str) -> dict:
    if not config.ROLE_MAILBOX:
        logger.warning("Message adressé à une adresse de service non transféré : boîte absente.")
        return {"status": "ignored"}
    address = inbound_service.normalize_address(recipient)
    key = dedupe.message_key(f"empreinte:{hashlib.sha256(raw).hexdigest()}", address, "role", False)
    state = dedupe.claim_message(key)
    if state == dedupe.DONE:
        return {"status": "duplicate"}
    if state == dedupe.BUSY:
        raise inbound_service.Deferred()
    status = "role"
    try:
        email_service.send_role_message(config.ROLE_MAILBOX, address, raw)
    except email_service.SendRejected:
        logger.warning("Message adressé à une adresse de service refusé par le service d'envoi.")
        status = "ignored"
    except BaseException:
        dedupe.release_message(key)
        raise
    dedupe.complete_message(key, status)
    return {"status": status}


def _process_recipient(db: Session, delivery: stalwart_service.Delivery, recipient: str) -> dict:
    token = stalwart_service.bounce_token(recipient)
    if token is not None:
        if not token:
            logger.info("Message adressé à l'adresse de rebond sans jeton : ignoré.")
            return {"status": "ignored"}
        return _process_dsn(db, delivery, recipient, token)
    if inbound_service.is_role_address(recipient):
        return _process_role(delivery.raw, recipient)
    if not delivery.envelope_sender and delivery.parsed.message.get_content_type() == "multipart/report":
        logger.info("Avis de non-remise adressé à un alias : ignoré.")
        return {"status": "ignored"}
    return inbound_service.process_once(db, _delivery_message(delivery, recipient))


def _settle(attempt, keep_earlier: bool) -> None:
    try:
        if keep_earlier:
            rate_limit.release([attempt])
        else:
            rate_limit.settle(attempt)
    except Exception as exc:
        logger.error("Suivi du message non effacé : %s", type(exc).__name__)


def _hand_to_team(recipients: list[str], raw: bytes) -> bool:
    deferred = False
    for recipient in recipients:
        try:
            _process_role(raw, recipient)
        except Exception as exc:
            deferred = True
            logger.error("Message adressé à une adresse de service différé : %s", type(exc).__name__)
    return deferred


def _notify_lost(envelope_sender: str, recipients: list[str], raw: bytes, unreadable: bool) -> bool:
    recipients = list(dict.fromkeys(map(inbound_service.normalize_address, recipients)))
    if _hand_to_team([recipient for recipient in recipients if inbound_service.is_role_address(recipient)], raw):
        return True
    outline = stalwart_service.outline(envelope_sender, recipients, raw)
    told = unavailable = False
    with SessionLocal() as db:
        for recipient in recipients:
            try:
                lost = inbound_service.lost_message(db, _delivery_message(outline, recipient))
                if lost is not None:
                    origin, destination, named = lost
                    delivery_service.content_refused(db, origin, destination, unreadable=unreadable, quiet=not named)
                    told = True
            except Exception as exc:
                db.rollback()
                unavailable = unavailable or getattr(exc, "status_code", None) == 503
                logger.error("Avis de message abandonné impossible : %s", type(exc).__name__)
    return unavailable and not told


def deliver(envelope_sender: str, recipients: list[str], raw: bytes) -> bool:
    content = hashlib.sha256("\x00".join((envelope_sender or "", *recipients)).encode("utf-8", "surrogateescape") + b"\x00" + raw).hexdigest()
    if not rate_limit.count(ATTEMPT_SCOPE, content, ATTEMPT_WINDOW_SECONDS):
        return _attempt(envelope_sender, recipients, raw, content, False)
    if not RESUMED.acquire(timeout=RESUMED_WAIT_SECONDS):
        logger.info("Message déjà interrompu différé : un autre est en cours de reprise.")
        return True
    try:
        return _attempt(envelope_sender, recipients, raw, content, True)
    finally:
        RESUMED.release()


def _attempt(envelope_sender: str, recipients: list[str], raw: bytes, content: str, resumed: bool) -> bool:
    attempt = rate_limit.reserve(ATTEMPT_SCOPE, content, MAX_INTERRUPTED_ATTEMPTS, ATTEMPT_WINDOW_SECONDS)
    if attempt is None:
        logger.error("Message abandonné : son traitement a interrompu l'API à plusieurs reprises.")
        return _notify_lost(envelope_sender, recipients, raw, False)
    deferred = True
    try:
        deferred = _deliver_once(envelope_sender, recipients, raw)
        return deferred
    finally:
        _settle(attempt, resumed and deferred)


def _reply_too_large(db, refused: inbound_service.ReplyTooLarge) -> None:
    logger.warning("Réponse abandonnée : texte trop long.")
    try:
        delivery_service.content_refused(db, refused.origin, refused.recipient)
    except Exception as exc:
        db.rollback()
        logger.error("Avis de réponse trop longue impossible : %s", type(exc).__name__)


def _deliver_once(envelope_sender: str, recipients: list[str], raw: bytes) -> bool:
    started = time.perf_counter()
    try:
        with supervision.watched():
            delivery = stalwart_service.parse_delivery(envelope_sender, recipients, raw)
    except RecursionError:
        logger.warning("Message abandonné : structure MIME illisible (imbrication trop profonde).")
        return _notify_lost(envelope_sender, recipients, raw, True)
    except mime_service.Unparseable as exc:
        logger.warning("Message abandonné : %s.", exc)
        return _notify_lost(envelope_sender, recipients, raw, True)
    waited = delivery_timing.upstream_seconds(delivery.headers)
    if waited is not None:
        delivery_timing.record(delivery_timing.UPSTREAM, waited)
    deferred = False
    with SessionLocal() as db:
        for recipient in dict.fromkeys(delivery.recipients):
            try:
                with supervision.watched():
                    _process_recipient(db, delivery, recipient)
            except inbound_service.Throttled:
                logger.info("Message abandonné : limite de transfert atteinte.")
            except inbound_service.Deferred:
                deferred = True
                logger.info("Message différé : limite de débit atteinte ou traitement concurrent.")
            except inbound_service.ReplyTooLarge as refused:
                _reply_too_large(db, refused)
            except inbound_service.Rejected:
                logger.error("Message abandonné : refus définitif du service d'envoi.")
            except Exception as exc:
                deferred = True
                db.rollback()
                logger.error("Echec du traitement du message : %s", type(exc).__name__)
    if not deferred:
        delivery_timing.record(delivery_timing.PROCESSING, (time.perf_counter() - started) * 1000)
    return deferred


class _Handler:
    def __init__(self, budget: _Budget) -> None:
        self.budget = budget

    def release(self, server) -> None:
        self.budget.release(getattr(server, "reserved", 0))
        server.reserved = 0

    async def handle_MAIL(self, server, session, envelope, address, mail_options):
        self.release(server)
        cost = _cost(_declared_size(mail_options), 0)
        if not self.budget.reserve(cost):
            logger.info("Réception interne saturée : message différé.")
            return OVER_BUDGET
        server.reserved = cost
        envelope.mail_from = address
        envelope.mail_options.extend(mail_options)
        return "250 2.1.0 OK"

    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):
        if len(envelope.rcpt_tos) >= MAX_RECIPIENTS:
            return TOO_MANY_RECIPIENTS
        envelope.rcpt_tos.append(address)
        envelope.rcpt_options.extend(rcpt_options)
        return "250 2.1.5 OK"

    async def handle_RSET(self, server, session, envelope):
        self.release(server)
        return "250 2.0.0 OK"

    async def handle_DATA(self, server, session, envelope):
        content = envelope.original_content
        cost = _cost(len(content), _breaks(content))
        if cost > MEMORY_BUDGET_BYTES:
            self.release(server)
            logger.warning("Message trop complexe pour la réception interne : refusé.")
            return TOO_COMPLEX
        if not self.budget.resize(server.reserved, cost):
            self.release(server)
            logger.info("Réception interne saturée : message différé.")
            return OVER_BUDGET
        server.reserved = cost
        try:
            deferred = await run_in_threadpool(_deliver_within, _Lender(self.budget, cost), envelope.mail_from, list(envelope.rcpt_tos), envelope.original_content)
        except Exception as exc:
            logger.error("Echec de la lecture du message : %s", type(exc).__name__)
            deferred = True
        finally:
            self.release(server)
        return DEFERRED if deferred else ACCEPTED


class _Receiver(SMTP):
    line_length_limit = READ_LIMIT_BYTES

    def __init__(self, handler: _Handler, loop: asyncio.AbstractEventLoop) -> None:
        super().__init__(
            handler,
            loop=loop,
            hostname=GREETING_HOSTNAME,
            ident=GREETING_IDENT,
            data_size_limit=MAX_MESSAGE_BYTES,
            enable_SMTPUTF8=True,
            decode_data=False,
            timeout=IDLE_TIMEOUT_SECONDS,
            auth_required=True,
            auth_require_tls=False,
            authenticator=_authenticate,
        )
        self.handler = handler
        self.reserved = 0
        self.counted = False

    @syntax("DATA")
    async def smtp_DATA(self, arg: str) -> None:
        if await self.check_helo_needed() or await self.check_auth_needed("DATA"):
            return
        if not self.envelope.rcpt_tos:
            await self.push("503 5.5.1 RCPT manquant")
            return
        if arg:
            await self.push("501 5.5.4 Syntaxe : DATA")
            return
        await self.push("354 Fin des donnees par <CR><LF>.<CR><LF>")
        content, refusal = await self._read_data()
        if refusal:
            self.handler.release(self)
            status = refusal
        else:
            self.envelope.content = self.envelope.original_content = content
            status = await self._call_handler_hook("DATA")
        self._set_post_data_state()
        await self.push(status)

    async def _read_data(self) -> tuple[bytes, str | None]:
        data = bytearray()
        lines = 0
        refusal = None
        line_start = True
        while True:
            try:
                piece = await self._reader.readuntil(b"\r\n")
            except asyncio.LimitOverrunError as error:
                piece = await self._reader.readexactly(error.consumed)
            if line_start:
                if piece == b".\r\n":
                    break
                lines += 1
                if lines % YIELD_EVERY_LINES == 0:
                    await asyncio.sleep(0)
                if piece.startswith(b"."):
                    piece = piece[1:]
            line_start = piece.endswith(b"\r\n")
            lines += piece.count(b"\n") + piece.count(b"\r") - 2 * piece.count(b"\r\n")
            if refusal:
                continue
            if len(data) + len(piece) > self.data_size_limit:
                refusal = TOO_BIG
            elif _cost(len(data) + len(piece), lines) > MEMORY_BUDGET_BYTES:
                refusal = TOO_COMPLEX
                logger.warning("Message trop complexe pour la réception interne : refusé.")
            elif not self._grow_reservation(_cost(len(data) + len(piece), lines)):
                refusal = OVER_BUDGET
                logger.info("Réception interne saturée : message différé.")
            if refusal:
                data = bytearray()
                continue
            data += piece
        return bytes(data), refusal

    def _grow_reservation(self, cost: int) -> bool:
        if cost <= self.reserved:
            return True
        budget = self.handler.budget
        for target in (min(MEMORY_BUDGET_BYTES, max(cost, self.reserved + RESERVATION_STEP_BYTES)), cost):
            if budget.resize(self.reserved, target):
                self.reserved = target
                return True
        return False

    def connection_made(self, transport: asyncio.BaseTransport) -> None:
        budget = self.handler.budget
        if not self.counted and budget.connections >= MAX_CONNECTIONS:
            logger.info("Réception interne : trop de connexions, nouvel essai demandé.")
            transport.write(TOO_MANY_CONNECTIONS)
            transport.close()
            return
        if not self.counted:
            budget.connections += 1
            self.counted = True
        super().connection_made(transport)

    def connection_lost(self, error: Exception | None) -> None:
        if not self.counted:
            return
        self.counted = False
        self.handler.budget.connections -= 1
        self.handler.release(self)
        super().connection_lost(error)


def enabled() -> bool:
    return bool(config.STALWART_INBOUND_HOST)


async def start(host: str | None = None, port: int | None = None) -> asyncio.AbstractServer:
    loop = asyncio.get_running_loop()
    handler = _Handler(_Budget())
    return await loop.create_server(
        lambda: _Receiver(handler, loop),
        host=host or config.STALWART_INBOUND_HOST,
        port=config.STALWART_INBOUND_PORT if port is None else port,
    )
