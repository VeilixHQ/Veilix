import base64
import binascii
import hashlib
import hmac
import logging
import quopri
import re
import smtplib
from dataclasses import dataclass
from email import message_from_bytes, policy
from email.message import Message
from email.utils import parseaddr

from app.core import config
from app.services import mime_service, sender_auth

logger = logging.getLogger("veilix.stalwart")

SMTP_TIMEOUT_SECONDS = 60
SMTP_LOCAL_HOSTNAME = "veilix-api"
VERP_TAG_LENGTH = 24
TRACE_HEADERS = {"received", "authentication-results", "received-spf", "return-path", "delivered-to"}
TRACE_PREFIXES = ("x-spam-", "arc-")
ADDRESS_STATUSES = ("5.1.", "5.2.1")
RETURNED_TYPES = ("text/rfc822-headers", "message/rfc822", "message/global-headers", "message/global")
RESULT_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]*$")


class SendError(Exception):
    pass


class SendRejected(SendError):
    pass


@dataclass
class Verdicts:
    spf: str | None = None
    dkim: str | None = None
    dmarc: str | None = None
    spam: bool = False
    score: float | None = None
    trusted: bool = False
    dmarc_domain: str | None = None


@dataclass
class HookMessage:
    envelope_sender: str
    recipients: list[str]
    parsed: mime_service.ParsedMessage
    raw: bytes
    headers: list[tuple[str, str]]
    verdicts: Verdicts
    from_address: str | None = None


def authorized(header: str | None) -> bool:
    secret = config.STALWART_HOOK_SECRET
    scheme, _, token = (header or "").strip().partition(" ")
    if not secret or scheme.lower() != "bearer":
        return False
    return hmac.compare_digest(token.strip().encode(), secret.encode())


def _normalize(address: str) -> str:
    return parseaddr(address or "")[1].strip().lower()


def _bounce_parts() -> tuple[str, str]:
    local, _, domain = (config.BOUNCE_ADDRESS or "").partition("@")
    if not local or not domain:
        return "bounces", config.SENDING_DOMAIN or config.DOMAIN
    return local, domain


def _tag(origin: str, recipient: str) -> str:
    material = f"verp:{_normalize(origin)}\0{_normalize(recipient)}"
    return hmac.new((config.HMAC_SECRET or "").encode(), material.encode(), hashlib.sha256).hexdigest()[:VERP_TAG_LENGTH]


def bounce_sender(origin: str, recipient: str) -> str:
    local, domain = _bounce_parts()
    return f"{local}+{_tag(origin, recipient)}@{domain}"


def bounce_token(recipient: str) -> str | None:
    local, _, domain = _normalize(recipient).partition("@")
    bounce_local, bounce_domain = _bounce_parts()
    base, plus, token = local.partition("+")
    if domain != bounce_domain or base != bounce_local:
        return None
    return token if plus else ""


def _deliver(envelope_sender: str, recipient: str, raw: bytes) -> None:
    try:
        with smtplib.SMTP(config.STALWART_SMTP_HOST, config.STALWART_SMTP_PORT, timeout=SMTP_TIMEOUT_SECONDS, local_hostname=SMTP_LOCAL_HOSTNAME) as smtp:
            smtp.ehlo(SMTP_LOCAL_HOSTNAME)
            if config.STALWART_SMTP_USER:
                smtp.login(config.STALWART_SMTP_USER, config.STALWART_SMTP_PASSWORD)
            smtp.sendmail(envelope_sender, [recipient], raw)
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
    except (smtplib.SMTPException, OSError) as exc:
        raise SendError(type(exc).__name__) from None


def send_message(data: dict, files: list | None = None) -> None:
    recipient = _normalize(data.get("to", ""))
    if not recipient:
        raise SendRejected("destinataire absent")
    try:
        mime = mime_service.build_mime(data, files)
    except (ValueError, TypeError) as exc:
        raise SendRejected(type(exc).__name__) from None
    _deliver(bounce_sender(data.get("from", ""), recipient), recipient, mime)


def send_mime(to: str, mime: bytes) -> None:
    recipient = _normalize(to)
    origin = message_from_bytes(mime, policy=policy.default).get("From", "")
    _deliver(bounce_sender(str(origin), recipient), recipient, mime)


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
    verdicts.dkim = "pass" if "pass" in dkim else ("fail" if "fail" in dkim else "none")
    verdicts.spf = spf[0] if spf else "none"
    verdicts.dmarc, verdicts.dmarc_domain = dmarc[0] if dmarc else ("none", None)
    return verdicts


def _rebuild(headers: list, contents: str) -> bytes:
    head = "".join(f"{name}:{value}" for name, value in headers)
    return (head + "\r\n" + contents).encode("utf-8", "replace")


def from_address(message: Message) -> str | None:
    values = [value for name, value in message.raw_items() if name.strip().lower() == "from"]
    if not values:
        return None
    if len(values) > 1:
        return ""
    raw = _unfold(str(values[0])).encode("utf-8", "surrogateescape").decode("utf-8", "replace")
    return sender_auth.single_address(raw)


def parse_hook(payload) -> HookMessage:
    if not isinstance(payload, dict):
        raise ValueError("requête invalide")
    envelope = payload.get("envelope")
    body = payload.get("message")
    if not isinstance(envelope, dict) or not isinstance(body, dict):
        raise ValueError("requête invalide")
    sender = envelope.get("from") if isinstance(envelope.get("from"), dict) else {}
    recipients = envelope.get("to") if isinstance(envelope.get("to"), list) else []
    raw_headers = body.get("headers")
    contents = body.get("contents")
    if not isinstance(raw_headers, list) or not isinstance(contents, str):
        raise ValueError("requête invalide")
    headers = []
    for item in raw_headers:
        if not (isinstance(item, list) and len(item) == 2 and all(isinstance(part, str) for part in item)):
            raise ValueError("en-tête invalide")
        headers.append((item[0], item[1]))
    raw = _rebuild(headers, contents)
    parsed = mime_service.parse_message(raw)
    return HookMessage(
        envelope_sender=_normalize(str(sender.get("address") or "")),
        recipients=[address for address in (_normalize(str(item.get("address") or "")) for item in recipients if isinstance(item, dict)) if address],
        parsed=parsed,
        raw=raw,
        headers=[(name.strip(), _unfold(value)) for name, value in headers],
        verdicts=trusted_verdicts(headers),
        from_address=from_address(parsed.message),
    )


def _field(block: Message, name: str) -> str:
    return _unfold(str(block.get(name, "") or ""))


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


def _returned_origin(message: Message, raw: bytes) -> str:
    boundary = message.get_boundary()
    if not boundary:
        return ""
    for chunk in raw.split(b"--" + boundary.encode("utf-8", "replace"))[1:]:
        parts = re.split(rb"\r?\n\r?\n", chunk.lstrip(b"\r\n"), maxsplit=1)
        if len(parts) != 2:
            continue
        head = message_from_bytes(parts[0] + b"\r\n\r\n", policy=policy.default)
        if head.get_content_type() not in RETURNED_TYPES:
            continue
        returned = message_from_bytes(_decoded(parts[1], str(head.get("Content-Transfer-Encoding", "") or "")).lstrip(b"\r\n"), policy=policy.default)
        return _normalize(str(returned.get("From", "") or ""))
    return ""


def _status_blocks(message: Message) -> list[Message]:
    for part in message.walk():
        if part.get_content_type() == "message/delivery-status":
            blocks = part.get_payload()
            return blocks if isinstance(blocks, list) else []
    return []


def dsn_events(message: Message, raw: bytes, token: str) -> list[dict]:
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
    own_report = bool(config.STALWART_AUTHSERV_ID) and reporting == config.STALWART_AUTHSERV_ID
    events = []
    for block in blocks[1:]:
        action = _field(block, "Action").lower()
        recipient = _normalize(_typed_value(_field(block, "Final-Recipient")) or _typed_value(_field(block, "Original-Recipient")))
        status = _field(block, "Status").split(" ")[0]
        if action != "failed" or not recipient:
            continue
        if not token or not hmac.compare_digest(token.encode(), _tag(origin, recipient).encode()):
            logger.warning("Avis de non-remise non reconnu : enveloppe de rebond invalide.")
            continue
        address_status = status.startswith(ADDRESS_STATUSES)
        if own_report and not address_status:
            logger.warning("Échec d'envoi signalé par notre serveur (%s) : vérifier le relais sortant.", status)
            continue
        if status.startswith("5."):
            severity, reason = "permanent", "bounce" if address_status else "generic"
        elif status.startswith("4."):
            severity, reason = "temporary", "generic"
        else:
            continue
        events.append({
            "event": "failed",
            "severity": severity,
            "reason": reason,
            "recipient": recipient,
            "message": {"headers": {"from": origin}},
        })
    return events
