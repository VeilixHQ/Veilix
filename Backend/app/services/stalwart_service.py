import base64
import binascii
import hashlib
import hmac
import logging
import quopri
import re
import smtplib
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from email import message_from_bytes, policy
from email.message import Message
from email.utils import parseaddr
from itertools import islice

import idna

from app.core import bounded_smtp, config, delivery_timing, rate_limit, supervision
from app.services import dkim_service, mime_service, relay_service, sender_auth

logger = logging.getLogger("veilix.stalwart")

SMTP_TIMEOUT_SECONDS = 60
SMTP_SENDING_SECONDS = 120
SMTP_REPLY_SECONDS = 60
SMTP_LATEST_SECONDS = 160
CLAIMED_HEAD_BYTES = 64 * 1024
CLAIMED_FROM_BYTES = 2048
CLAIMED_FROM = re.compile(rb"(?i)(?<![^\r\n])from[ \t]*+:([^\r\n]*+(?:(?:\r\n|[\r\n])[ \t][^\r\n]*+)*+)")
END_OF_HEAD = re.compile(rb"\r?\n\r?\n")
SMTP_LOCAL_HOSTNAME = "veilix-api"
VERP_TAG_LENGTH = 24
VERP_DAY_LENGTH = 4
DAY_SECONDS = 24 * 3600
DIRECT_LOCAL_PART = "direct"
TRACE_HEADERS = {"received", "authentication-results", "received-spf", "return-path", "delivered-to"}
TRACE_PREFIXES = ("x-spam-", "arc-")
ADDRESS_STATUSES = ("5.1.", "5.2.1")
SENDER_STATUSES = ("5.1.7", "5.1.8")
MAILBOX_STATUS = re.compile(r"[45]\.2\.[012]|4\.1\.(?![78]$)\d{1,3}|5\.1\.[059]")
FORMAT_STATUS = "5.6."
CONTENT_STATUSES = ("5.6.", "5.7.", "5.3.4")
DELIVERED_ACTIONS = ("delivered", "relayed", "expanded")
NOTIFY_OPTIONS = ("NOTIFY=SUCCESS,DELAY,FAILURE",)
RETURN_OPTIONS = ("RET=HDRS",)
DIRECT_SCOPE = "direct-send"
DIRECT_ORIGIN_SCOPE = "direct-send-origin"
DIRECT_BOX_SCOPE = "direct-send-box"
DIRECT_FIRST_SCOPE = "direct-first"
DIRECT_FIRST_ORIGIN_SCOPE = "direct-first-origin"
DIRECT_FIRST_BOX_SCOPE = "direct-first-box"
DIRECT_BURST_SCOPE = "direct-burst"
DIRECT_SERVICE_SCOPE = "direct-service"
SIGNED_SCOPE = "direct-signed"
SIGNED_OWNER_SCOPE = "direct-signed-owner"
SIGNED_BURST_SCOPE = "direct-signed-burst"
SIGNED_FIRST_SCOPE = "direct-signed-first"
SIGNED_FIRST_OWNER_SCOPE = "signed-first-owner"
DIRECT_FIRST_PER_HUNDRED = 1
DIRECT_SHARES = 5
HOUR_SECONDS = 3600
RETURNED_TYPES = ("text/rfc822-headers", "message/rfc822", "message/global-headers", "message/global")
BLANK_LINE = re.compile(rb"\r?\n\r?\n")
STATUS_CODE = re.compile(r"[245]\.\d{1,3}\.\d{1,3}")
DIAGNOSTIC_LENGTH = 200
DIAGNOSTIC_INPUT = 4 * DIAGNOSTIC_LENGTH
DIAGNOSTIC_MASKS = (
    (re.compile(r"(?<!\S)[^\s@]*+@\S*+"), "<adresse>"),
    (re.compile(r"\b(?:[0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}\b"), "<ip>"),
    (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b"), "<ip>"),
    (re.compile(r"\b(?:[A-Za-z0-9-]++\.)+[A-Za-z][A-Za-z0-9-]*\b"), "<hôte>"),
    (re.compile(r"=[^\s;,()\[\]<>]++"), "=<id>"),
    (re.compile(r"[^\w\s.,;:()\[\]<>/'\"=+-]"), ""),
)
RESULT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]*$")


EXTERNAL_HEADERS = ("received", "authentication-results")


class SendError(Exception):
    pass


class SendRejected(SendError):
    pass


class DirectLimit(SendError):
    def __init__(self, message: str = "", own: bool = True):
        super().__init__(message)
        self.own = own


@dataclass
class Verdicts:
    spf: str | None = None
    dkim: str | None = None
    dmarc: str | None = None
    spam: bool = False
    score: float | None = None
    trusted: bool = False
    dmarc_domain: str | None = None
    dkim_domains: tuple[str, ...] = ()


@dataclass
class Delivery:
    envelope_sender: str
    recipients: list[str]
    parsed: mime_service.ParsedMessage
    raw: bytes
    headers: list[tuple[str, str]]
    verdicts: Verdicts
    from_address: str | None = None


def _now() -> float:
    return time.time()


def _normalize(address: str) -> str:
    value = parseaddr(address or "")[1].strip().lower()
    local, at, domain = value.rpartition("@")
    if not at or domain.isascii():
        return value
    try:
        return f"{local}@{idna.encode(domain.rstrip('.'), uts46=True).decode('ascii')}"
    except (idna.IDNAError, UnicodeError, ValueError):
        return value


def _bounce_parts() -> tuple[str, str]:
    local, _, domain = (config.BOUNCE_ADDRESS or "").partition("@")
    if not local or not domain:
        return "bounces", config.SENDING_DOMAIN or config.DOMAIN
    return local, domain


def _mac(material: str) -> str:
    return hmac.new((config.HMAC_SECRET or "").encode(), material.encode(), hashlib.sha256).hexdigest()[:VERP_TAG_LENGTH]


def _legacy_tag(origin: str, recipient: str) -> str:
    return _mac(f"verp:{_normalize(origin)}\0{_normalize(recipient)}")


def _dated_tag(origin: str, recipient: str, day: int) -> str:
    stamp = f"{day:0{VERP_DAY_LENGTH}x}"
    return stamp + _mac(f"verp-dated:{stamp}\0{_normalize(origin)}\0{_normalize(recipient)}")


def _today() -> int:
    return int(_now() // DAY_SECONDS)


def _tag(origin: str, recipient: str) -> str:
    return _dated_tag(origin, recipient, _today())


def _legacy_accepted() -> bool:
    until = config.VERP_LEGACY_ACCEPTED_UNTIL
    return until is not None and datetime.fromtimestamp(_now(), timezone.utc).replace(tzinfo=None) < until


def tag_valid(token: str, origin: str, recipient: str) -> bool:
    if len(token) == VERP_TAG_LENGTH:
        return _legacy_accepted() and hmac.compare_digest(token.encode(), _legacy_tag(origin, recipient).encode())
    if len(token) != VERP_DAY_LENGTH + VERP_TAG_LENGTH:
        return False
    try:
        day = int(token[:VERP_DAY_LENGTH], 16)
    except ValueError:
        return False
    age = _today() - day
    if not -1 <= age <= config.VERP_TOKEN_DAYS:
        return False
    return hmac.compare_digest(token.encode(), _dated_tag(origin, recipient, day).encode())


def _envelope_domain(origin: str, default: str) -> str:
    domain = _normalize(origin).rpartition("@")[2]
    return domain if domain and domain == config.SYSTEM_DOMAIN else default


def bounce_sender(origin: str, recipient: str) -> str:
    local, domain = _bounce_parts()
    return f"{local}+{_tag(origin, recipient)}@{_envelope_domain(origin, domain)}"


def direct_sender(origin: str, recipient: str) -> str:
    _, domain = _bounce_parts()
    return f"{DIRECT_LOCAL_PART}+{_tag(origin, recipient)}@{_envelope_domain(origin, domain)}"


def bounce_token(recipient: str) -> str | None:
    local, _, domain = _normalize(recipient).partition("@")
    bounce_local, bounce_domain = _bounce_parts()
    base, plus, token = local.partition("+")
    if domain == bounce_domain:
        accepted = (bounce_local, DIRECT_LOCAL_PART)
    elif domain == config.SYSTEM_DOMAIN:
        accepted = (bounce_local, DIRECT_LOCAL_PART)
    else:
        accepted = ()
    if base not in accepted:
        return None
    return token if plus else ""


def direct_bounce(recipient: str) -> bool:
    return _normalize(recipient).partition("@")[0].partition("+")[0] == DIRECT_LOCAL_PART


def _deliver(envelope_sender: str, recipient: str, raw: bytes, notify: bool = False) -> None:
    started = time.perf_counter()
    _transmit(envelope_sender, recipient, raw, notify)
    delivery_timing.record(delivery_timing.SUBMISSION, (time.perf_counter() - started) * 1000)


def _transmit(envelope_sender: str, recipient: str, raw: bytes, notify: bool) -> None:
    seconds = min(SMTP_SENDING_SECONDS, SMTP_LATEST_SECONDS - supervision.elapsed())
    if seconds <= 0:
        raise SendError("temps de traitement épuisé avant l'envoi")
    try:
        with bounded_smtp.Client(config.STALWART_SMTP_HOST, config.STALWART_SMTP_PORT, SMTP_TIMEOUT_SECONDS, seconds, SMTP_REPLY_SECONDS, SMTP_LOCAL_HOSTNAME) as smtp:
            smtp.ehlo(SMTP_LOCAL_HOSTNAME)
            if config.STALWART_SMTP_USER:
                smtp.login(config.STALWART_SMTP_USER, config.STALWART_SMTP_PASSWORD)
            mail_options = list(RETURN_OPTIONS) if notify and smtp.has_extn("dsn") else []
            rcpt_options = list(NOTIFY_OPTIONS) if mail_options else []
            if not (envelope_sender + recipient).isascii():
                if not smtp.has_extn("smtputf8"):
                    raise SendRejected("adresse non ASCII sans SMTPUTF8")
                mail_options.append("SMTPUTF8")
            smtp.sendmail(envelope_sender, [recipient], raw, mail_options=mail_options, rcpt_options=rcpt_options)
    except smtplib.SMTPRecipientsRefused as exc:
        codes = [code for code, _ in exc.recipients.values()]
        if codes and all(500 <= code < 600 for code in codes):
            raise SendRejected("destinataire refusé") from None
        raise SendError("destinataire refusé temporairement") from None
    except smtplib.SMTPDataError as exc:
        if 500 <= exc.smtp_code < 600:
            raise SendRejected(f"message refusé ({exc.smtp_code})") from None
        raise SendError(f"message refusé temporairement ({exc.smtp_code})") from None
    except smtplib.SMTPSenderRefused as exc:
        logger.error("Stalwart refuse l'expéditeur d'enveloppe (%s) : vérifier le compte d'envoi.", exc.smtp_code)
        raise SendError("expéditeur refusé") from None
    except smtplib.SMTPAuthenticationError:
        logger.error("Authentification refusée par Stalwart : vérifier STALWART_SMTP_USER et STALWART_SMTP_PASSWORD.")
        raise SendError("authentification refusée") from None
    except UnicodeError:
        raise SendRejected("adresse illisible") from None
    except (smtplib.SMTPException, OSError) as exc:
        raise SendError(type(exc).__name__) from None


def _address_status(status: str) -> bool:
    return status.startswith(ADDRESS_STATUSES) and status not in SENDER_STATUSES


def _failure_reason(status: str) -> str:
    if MAILBOX_STATUS.fullmatch(status):
        return "generic"
    if _address_status(status):
        return "bounce"
    return "content" if status.startswith(CONTENT_STATUSES) else "other"


def _service_origin(origin: str) -> bool:
    return _normalize(origin) == f"noreply@{config.SYSTEM_DOMAIN}"


def _reserve_all(wanted) -> list | None:
    taken = []
    for scope, identifier, limit in wanted:
        reservation = rate_limit.reserve(scope, identifier, limit, HOUR_SECONDS)
        if reservation is None:
            rate_limit.release(taken)
            return None
        taken.append(reservation)
    return taken


def _mailbox(address: str) -> str:
    local, at, domain = _normalize(address).rpartition("@")
    return f"{local.partition('+')[0] or local}{at}{domain}"


def _burst_shares(limit: int) -> tuple[int, int]:
    share = max(1, limit // DIRECT_SHARES - max(1, limit * DIRECT_FIRST_PER_HUNDRED // 100))
    return max(1, share // 2), share


def _direct_reservations(origin: str, recipient: str) -> list | None:
    limit = config.DIRECT_SEND_LIMIT_PER_HOUR
    everyone = (DIRECT_SCOPE, "all", limit)
    if _service_origin(origin):
        return _reserve_all([(DIRECT_SERVICE_SCOPE, "all", max(1, limit // 5)), everyone])
    alias, box = _normalize(origin), _mailbox(recipient)
    first = max(1, limit * DIRECT_FIRST_PER_HUNDRED // 100)
    alias_share, box_share = _burst_shares(limit)
    protected = [
        (DIRECT_FIRST_ORIGIN_SCOPE, alias, first),
        (DIRECT_FIRST_BOX_SCOPE, box, first),
        (DIRECT_FIRST_SCOPE, "all", max(1, limit * 3 // 10)),
        everyone,
    ]
    burst = [
        (DIRECT_ORIGIN_SCOPE, alias, alias_share),
        (DIRECT_BOX_SCOPE, box, box_share),
        (DIRECT_BURST_SCOPE, "all", max(1, limit // 2)),
        everyone,
    ]
    return _reserve_all(protected) or _reserve_all(burst)


def _signed_reservations(owner: int) -> list | None:
    limit = config.DIRECT_SEND_LIMIT_PER_HOUR
    if limit < 1:
        return None
    everyone = (SIGNED_SCOPE, "all", max(1, limit // 2))
    protected = [
        (SIGNED_FIRST_OWNER_SCOPE, str(owner), max(1, limit * DIRECT_FIRST_PER_HUNDRED // 100)),
        (SIGNED_FIRST_SCOPE, "all", max(1, limit // 2 - limit // 3)),
        everyone,
    ]
    burst = [
        (SIGNED_OWNER_SCOPE, str(owner), max(1, limit // 4)),
        (SIGNED_BURST_SCOPE, "all", max(1, limit // 3)),
        everyone,
    ]
    return _reserve_all(protected) or _reserve_all(burst)


def _own_share_spent(signer: dkim_service.Signer | None, origin: str, recipient: str) -> bool:
    limit = config.DIRECT_SEND_LIMIT_PER_HOUR
    if signer:
        return rate_limit.count(SIGNED_OWNER_SCOPE, str(signer.owner), HOUR_SECONDS) >= max(1, limit // 4)
    if _service_origin(origin):
        return False
    alias_share, box_share = _burst_shares(limit)
    return (
        rate_limit.count(DIRECT_ORIGIN_SCOPE, _normalize(origin), HOUR_SECONDS) >= alias_share
        or rate_limit.count(DIRECT_BOX_SCOPE, _mailbox(recipient), HOUR_SECONDS) >= box_share
    )


def _deliver_direct(origin: str, recipient: str, mime: bytes, account: str = "", signer: dkim_service.Signer | None = None) -> None:
    from app.services import delivery_service

    reservations = _signed_reservations(signer.owner) if signer else _direct_reservations(account or origin, recipient)
    if reservations is None:
        logger.warning("Limite horaire d'envoi direct atteinte : message différé.")
        raise DirectLimit("limite d'envoi direct atteinte", _own_share_spent(signer, account or origin, recipient))
    try:
        _deliver(direct_sender(origin, recipient), recipient, mime, notify=delivery_service.is_degraded(recipient))
    except SendError:
        rate_limit.release(reservations)
        raise


def _relay_or_direct(origin: str, recipient: str, mime: bytes, account: str = "") -> None:
    if relay_service.prefers_direct(recipient):
        logger.info("Destinataire servi en direct : message confié à l'envoi direct.")
        try:
            _deliver_direct(origin, recipient, mime, account)
            return
        except DirectLimit:
            if not _service_origin(origin):
                raise
            logger.warning("Part de l'envoi direct réservée au service épuisée : courriel confié au relais.")
    if _service_origin(origin):
        _deliver(bounce_sender(origin, recipient), recipient, mime)
        return
    if not relay_service.relay_accepts(mime):
        logger.info("Format refusé par le relais : message confié à l'envoi direct.")
        _deliver_direct(origin, recipient, mime, account)
        return
    copy = relay_service.keep(mime, recipient, _normalize(account or origin))
    try:
        _deliver(bounce_sender(origin, recipient), recipient, mime, notify=copy is not None)
    except SendError:
        relay_service.discard(copy)
        raise


def _readable_status(status: str) -> str:
    return status if STATUS_CODE.fullmatch(status) else "statut illisible"


def _submit(origin: str, recipient: str, mime: bytes, signer: dkim_service.Signer | None, account: str = "") -> None:
    if signer is None:
        _relay_or_direct(origin, recipient, mime, account)
        return
    if _normalize(origin).rpartition("@")[2] != signer.domain:
        raise SendRejected("domaine d'expéditeur différent du domaine signé")
    with mime_service.one_at_a_time(len(mime)):
        signed = dkim_service.sign(mime, signer)
    _deliver_direct(origin, recipient, signed, account, signer)


def resend_direct(recipient: str, mime: bytes, account: str = "") -> None:
    origins = message_from_bytes(mime_service.head(mime), policy=policy.default).get_all("From") or []
    if len(origins) != 1:
        raise SendRejected("en-tête From absent ou multiple")
    _deliver_direct(str(origins[0]), _normalize(recipient), mime, account)


def send_message(data: dict, files: list | None = None, signer: dkim_service.Signer | None = None) -> None:
    recipient = _normalize(data.get("to", ""))
    if not recipient:
        raise SendRejected("destinataire absent")
    try:
        mime = mime_service.build_mime(data, files)
    except (ValueError, TypeError) as exc:
        raise SendRejected(type(exc).__name__) from None
    _submit(data.get("from", ""), recipient, mime, signer, data.get("origin") or "")


def send_mime(to: str, mime: bytes, signer: dkim_service.Signer | None = None, account: str = "") -> None:
    recipient = _normalize(to)
    origins = message_from_bytes(mime_service.head(mime), policy=policy.default).get_all("From") or []
    if len(origins) != 1:
        raise SendRejected("en-tête From absent ou multiple")
    _submit(str(origins[0]), recipient, mime, signer, account)


def _unfold(value: str) -> str:
    return " ".join(value.split())


def _quoted(value: str, start: int) -> int:
    index = start + 1
    while index < len(value):
        if value[index] == "\\":
            index += 2
            continue
        if value[index] == '"':
            return index + 1
        index += 1
    raise ValueError("chaîne entre guillemets non fermée")


def _comment_end(value: str, start: int) -> int:
    depth, index = 0, start
    while index < len(value):
        ch = value[index]
        if ch == "\\":
            index += 2
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                return index + 1
        index += 1
    raise ValueError("commentaire non fermé")


def _tokens(value: str) -> list[str]:
    tokens, word, index = [], "", 0
    while index < len(value):
        ch = value[index]
        if ch == '"':
            end = _quoted(value, index)
            word += value[index:end]
            index = end
            continue
        if ch == ")":
            raise ValueError("parenthèse fermante isolée")
        if ch == "(" or ch.isspace() or ch in ";=":
            if word:
                tokens.append(word)
                word = ""
            if ch == "(":
                index = _comment_end(value, index)
                continue
            if ch in ";=":
                tokens.append(ch)
        else:
            word += ch
        index += 1
    if word:
        tokens.append(word)
    return tokens


def _resinfo(tokens: list[str]) -> tuple[str, str, dict[str, str]]:
    if len(tokens) < 3 or len(tokens) % 3:
        raise ValueError("résultat mal formé")
    triples = [tokens[index:index + 3] for index in range(0, len(tokens), 3)]
    for name, equal, value in triples:
        if equal != "=" or not RESULT_NAME.match(name) or value in ("=", ";"):
            raise ValueError("résultat mal formé")
    (method, _, result), *rest = triples
    if not RESULT_NAME.match(result):
        raise ValueError("résultat mal formé")
    props = {}
    for name, _, value in rest:
        name = name.lower()
        if name == "reason":
            continue
        if "." not in name or name in props:
            raise ValueError("propriété mal formée")
        props[name] = value.lower()
    return method.partition("/")[0].lower(), result.lower(), props


def parse_results(value: str) -> tuple[str, list[tuple[str, str, dict[str, str]]]]:
    tokens = _tokens(_unfold(value))
    segments, current = [], []
    for token in tokens:
        if token == ";":
            segments.append(current)
            current = []
        else:
            current.append(token)
    segments.append(current)
    head, *resinfos = segments
    if not head or len(head) > 2 or "=" in head:
        raise ValueError("identifiant du serveur mal formé")
    if resinfos == [["none"]]:
        return head[0].lower(), []
    return head[0].lower(), [_resinfo(tokens) for tokens in resinfos]


def _top_block(raw_headers: list[tuple[str, str]]) -> list[tuple[str, str]]:
    block = []
    for name, value in raw_headers:
        key = name.strip().lower()
        if key not in TRACE_HEADERS and not key.startswith(TRACE_PREFIXES):
            break
        block.append((key, value))
    return block


def _authserv(value: str) -> str:
    head = _unfold(value).partition(";")[0].split()
    return head[0].lower() if head else ""


def _spam(block: list[tuple[str, str]], verdicts: Verdicts) -> None:
    score = next((value for key, value in block if key == "x-spam-score"), None)
    if score is None:
        return
    label, _, rest = _unfold(score).partition(",")
    verdicts.spam = label.strip().lower() == "spam"
    match = re.search(r"score=(-?\d+(?:\.\d+)?)", rest)
    verdicts.score = float(match.group(1)) if match else None


def _unauthenticated(verdicts: Verdicts) -> Verdicts:
    logger.warning("Authentication-Results de tête ambigu : aucun verdict retenu.")
    verdicts.spf = verdicts.dkim = verdicts.dmarc = "none"
    return verdicts


def _signed_domain(props: dict[str, str]) -> str:
    domain = props.get("header.d") or props.get("header.i", "").rpartition("@")[2]
    return domain.strip().lower().rstrip(".")


def trusted_verdicts(raw_headers: list[tuple[str, str]]) -> Verdicts:
    block = _top_block(raw_headers)
    found = next((value for key, value in block if key == "authentication-results"), None)
    if found is None:
        return Verdicts()
    if not config.STALWART_AUTHSERV_ID or _authserv(found) != config.STALWART_AUTHSERV_ID:
        logger.warning("Authentication-Results de tête émis par un autre serveur : verdicts ignorés.")
        return Verdicts()
    verdicts = Verdicts(trusted=True)
    _spam(block, verdicts)
    try:
        authserv, results = parse_results(found)
    except ValueError:
        return _unauthenticated(verdicts)
    spf = [result for method, result, props in results if method == "spf" and "smtp.mailfrom" in props]
    dmarc = [(result, props.get("header.from")) for method, result, props in results if method == "dmarc"]
    if authserv != config.STALWART_AUTHSERV_ID or len(spf) > 1 or len(dmarc) > 1:
        return _unauthenticated(verdicts)
    dkim = [result for method, result, _ in results if method == "dkim"]
    verdicts.dkim_domains = tuple(sorted({_signed_domain(props) for method, result, props in results if method == "dkim" and result == "pass"} - {""}))
    verdicts.dkim = "pass" if "pass" in dkim else ("fail" if "fail" in dkim else "none")
    verdicts.spf = spf[0] if spf else "none"
    verdicts.dmarc, verdicts.dmarc_domain = dmarc[0] if dmarc else ("none", None)
    return verdicts


def _text(value) -> str:
    return str(value).encode("utf-8", "surrogateescape").decode("utf-8", "replace")


def from_address(message: Message) -> str | None:
    values = [value for name, value in message.raw_items() if name.strip().lower() == "from"]
    if not values:
        return None
    if len(values) > 1:
        return ""
    return sender_auth.single_address(_unfold(_text(values[0])))


def _claimed_from(raw: bytes, end: int) -> tuple[str, str | None]:
    fields = [match[1] for match in islice(CLAIMED_FROM.finditer(raw, 0, end), 2)]
    if not fields:
        return "", None
    if len(fields) > 1 or len(fields[0]) > CLAIMED_FROM_BYTES:
        return "", ""
    value = _unfold(fields[0].decode("utf-8", "replace"))
    return value, sender_auth.single_address(value)


def outline(envelope_sender: str, recipients: list[str], raw: bytes) -> Delivery:
    blank = END_OF_HEAD.search(raw)
    end = blank.start() if blank else len(raw)
    top = raw[:min(end, CLAIMED_HEAD_BYTES)]
    from_header, claimed, headers, message = "", "", [], Message()
    try:
        from_header, claimed = _claimed_from(raw, end)
        message = message_from_bytes(top, policy=policy.compat32)
        headers = _headers(message)
    except Exception as exc:
        logger.warning("En-têtes d'un message abandonné illisibles : %s", type(exc).__name__)
    return Delivery(
        envelope_sender=_normalize(envelope_sender),
        recipients=recipients,
        parsed=mime_service.ParsedMessage(message=message, from_header=from_header),
        raw=top,
        headers=[(name.strip(), _unfold(value)) for name, value in headers],
        verdicts=trusted_verdicts(headers),
        from_address=claimed,
    )


def _headers(message: Message) -> list[tuple[str, str]]:
    return [(_text(name), _text(value)) for name, value in message.raw_items()]


def parse_delivery(envelope_sender: str, recipients: list[str], raw: bytes) -> Delivery:
    parsed = mime_service.parse_message(raw)
    headers = _headers(parsed.message)
    return Delivery(
        envelope_sender=_normalize(envelope_sender),
        recipients=[address for address in (_normalize(item) for item in recipients) if address],
        parsed=parsed,
        raw=raw,
        headers=[(name.strip(), _unfold(value)) for name, value in headers],
        verdicts=trusted_verdicts(headers),
        from_address=from_address(parsed.message),
    )


def _diagnostic(block: Message) -> str:
    return _masked_diagnostic(_raw_field(block, "Diagnostic-Code"))


MAX_FIELD_LENGTH = 1024


def _field(block: Message, name: str) -> str:
    return _unfold(_raw_field(block, name)[:MAX_FIELD_LENGTH])


def _raw_field(block: Message, name: str) -> str:
    wanted = name.lower()
    for key, value in block.raw_items():
        if key.lower() == wanted:
            return value if isinstance(value, str) else str(value)
    return ""


def _typed_value(value: str) -> str:
    kind, sep, rest = value.partition(";")
    return (rest if sep else kind).strip()


def _decoded(body: bytes, encoding: str) -> bytes:
    encoding = encoding.strip().lower()
    try:
        if encoding == "quoted-printable":
            return quopri.decodestring(body)
        if encoding == "base64":
            return base64.b64decode(body)
    except (binascii.Error, ValueError):
        return b""
    return body


def _returned_headers(message: Message, raw: bytes) -> Message | None:
    boundary = message.get_boundary()
    if not boundary:
        return None
    delimiter = re.compile(rb"[\r\n]--" + re.escape(boundary.encode("utf-8", "replace")) + rb"(?:--)?[ \t]*+(?:[\r\n]++|\Z)")
    found = delimiter.search(raw)
    while found:
        start = found.end()
        found = delimiter.search(raw, start - 1)
        end = found.start() if found else len(raw)
        blank = BLANK_LINE.search(raw, start, end)
        if blank is None:
            continue
        head = message_from_bytes(raw[start:blank.start()] + b"\r\n\r\n", policy=policy.default)
        if head.get_content_type() not in RETURNED_TYPES:
            continue
        returned = _decoded(raw[blank.end():end], str(head.get("Content-Transfer-Encoding", "") or "")).lstrip(b"\r\n")
        blank = BLANK_LINE.search(returned, 0, mime_service.MAX_HEAD_BYTES)
        if blank is None and len(returned) > mime_service.MAX_HEAD_BYTES:
            return None
        returned = returned[:blank.end()] if blank else returned
        if mime_service.oversized_headers(returned):
            return None
        return message_from_bytes(returned, policy=policy.default)
    return None


def _origin_of(returned: Message) -> str:
    values = returned.get_all("From") or []
    if len(values) != 1:
        return ""
    addresses = [address.addr_spec for address in getattr(values[0], "addresses", ()) if address.domain]
    if len(addresses) > 1:
        return ""
    if addresses:
        return addresses[0].strip().lower()
    raw = str(values[0])
    start = raw.rfind("<")
    end = raw.find(">", start + 1)
    if start < 0 or end < 0:
        return _normalize(raw)
    return _normalize(raw[start:end + 1])


def _returned_origin(message: Message, raw: bytes) -> str:
    returned = _returned_headers(message, raw)
    return _origin_of(returned) if returned is not None else ""


def dsn_origin(message: Message, raw: bytes) -> str:
    return _returned_origin(message, raw) if message.get_content_type() == "multipart/report" else ""


def _status_blocks(message: Message) -> list[Message]:
    for part in message.walk():
        if part.get_content_type() == "message/delivery-status":
            blocks = part.get_payload()
            return blocks if isinstance(blocks, list) else []
    return []


def _masked_diagnostic(value: str) -> str:
    value = value or ""
    text = _unfold(value[:DIAGNOSTIC_INPUT])
    if len(value) > DIAGNOSTIC_INPUT and not value[DIAGNOSTIC_INPUT].isspace():
        text = text.rpartition(" ")[0]
    text = "".join(char for char in text if char.isascii() and char.isprintable())
    for pattern, replacement in DIAGNOSTIC_MASKS:
        text = pattern.sub(replacement, text)
    return " ".join(text.split())[:DIAGNOSTIC_LENGTH] or "sans diagnostic"


def forged_report(delivery: Delivery) -> bool:
    message = delivery.parsed.message
    blocks = _status_blocks(message) if message.get_content_type() == "multipart/report" else []
    ours = bool(blocks) and bool(config.STALWART_AUTHSERV_ID) and _typed_value(_field(blocks[0], "Reporting-MTA")).lower() == config.STALWART_AUTHSERV_ID
    return ours and any(name.strip().lower() in EXTERNAL_HEADERS for name, _ in delivery.headers)


def dsn_events(message: Message, raw: bytes, token: str, direct: bool = False) -> list[dict]:
    if message.get_content_type() != "multipart/report":
        return []
    blocks = _status_blocks(message)
    if not blocks:
        return []
    origin = _returned_origin(message, raw)
    if not origin:
        logger.warning("Avis de non-remise sans en-têtes du message d'origine : ignoré.")
        return []
    reporting = _typed_value(_field(blocks[0], "Reporting-MTA")).lower()
    own_report = not direct and bool(config.STALWART_AUTHSERV_ID) and reporting == config.STALWART_AUTHSERV_ID
    events = []
    for block in blocks[1:]:
        action = _field(block, "Action").lower()
        recipient = _normalize(_typed_value(_field(block, "Final-Recipient")) or _typed_value(_field(block, "Original-Recipient")))
        status = _field(block, "Status").split(" ")[0]
        if action != "failed" or not recipient:
            continue
        if not token or not tag_valid(token, origin, recipient):
            logger.warning("Avis de non-remise non reconnu : enveloppe de rebond invalide.")
            continue
        address_status = _address_status(status)
        if own_report and status.startswith("5.") and not address_status:
            continue
        if own_report and not address_status:
            logger.warning("Échec d'envoi signalé par notre serveur (%s) : vérifier le relais sortant.", _readable_status(status))
            continue
        if status.startswith("5."):
            severity, reason = "permanent", _failure_reason(status)
        elif status.startswith("4."):
            severity, reason = "temporary", _failure_reason(status)
        else:
            continue
        logger.warning("Avis de non-remise reçu (%s, %s) : %s", _readable_status(status), "envoi direct" if direct else "relais", _diagnostic(block))
        events.append({
            "event": "failed",
            "severity": severity,
            "reason": reason,
            "recipient": recipient,
            "message": {"headers": {"from": origin}},
        })
    return events


def relay_refusals(message: Message, raw: bytes, token: str) -> list[tuple[str, str, str, bool]]:
    if message.get_content_type() != "multipart/report" or not config.STALWART_AUTHSERV_ID:
        return []
    blocks = _status_blocks(message)
    if not blocks or _typed_value(_field(blocks[0], "Reporting-MTA")).lower() != config.STALWART_AUTHSERV_ID:
        return []
    returned = _returned_headers(message, raw)
    if returned is None:
        return []
    origin = _origin_of(returned)
    message_id = " ".join(str(returned.get("Message-ID", "") or "").split())
    if not origin:
        return []
    refusals = []
    for block in blocks[1:]:
        recipient = _normalize(_typed_value(_field(block, "Final-Recipient")) or _typed_value(_field(block, "Original-Recipient")))
        if _field(block, "Action").lower() != "failed" or not recipient:
            continue
        status = _field(block, "Status").split(" ")[0]
        if not status.startswith("5.") or _address_status(status):
            continue
        if not token or not tag_valid(token, origin, recipient):
            logger.warning("Refus du relais non reconnu : enveloppe de rebond invalide.")
            continue
        refusals.append((recipient, origin, message_id, status.startswith(FORMAT_STATUS)))
    return refusals


def relay_deliveries(message: Message, raw: bytes, token: str) -> list[tuple[str, str, bool]]:
    if message.get_content_type() != "multipart/report" or not token:
        return []
    blocks = _status_blocks(message)
    returned = _returned_headers(message, raw) if blocks else None
    if returned is None:
        return []
    origin = _normalize(str(returned.get("From", "") or ""))
    message_id = " ".join(str(returned.get("Message-ID", "") or "").split())
    if not origin or not message_id:
        return []
    deliveries = []
    for block in blocks[1:]:
        recipient = _normalize(_typed_value(_field(block, "Final-Recipient")) or _typed_value(_field(block, "Original-Recipient")))
        action = _field(block, "Action").lower()
        if action not in DELIVERED_ACTIONS or not recipient:
            continue
        if not tag_valid(token, origin, recipient):
            logger.warning("Avis de remise non reconnu : enveloppe de rebond invalide.")
            continue
        deliveries.append((recipient, message_id, action == DELIVERED_ACTIONS[0]))
    return deliveries
