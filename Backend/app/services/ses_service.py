import logging
import threading
from dataclasses import dataclass, field
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from app.core import config

logger = logging.getLogger("veilix.ses")

PERMANENT_ERRORS = ("MessageRejected", "BadRequestException")
VERDICTS = {"PASS": "Pass", "FAIL": "Fail", "GRAY": "Neutral"}
SPAM_SCORE = "5"
RAW_HEADER_LIMIT = 500

_lock = threading.Lock()
_clients: dict[str, object] = {}


class SesError(Exception):
    pass


class SesRejected(SesError):
    pass


@dataclass
class ParsedMessage:
    from_header: str
    subject: str
    message_id: str
    text: str
    html: str
    headers: list[tuple[str, str]] = field(default_factory=list)
    attachments: list[tuple[str, bytes, str]] = field(default_factory=list)


def _client(name: str):
    with _lock:
        if name not in _clients:
            _clients[name] = boto3.client(
                name,
                region_name=config.SES_REGION,
                config=Config(retries={"max_attempts": 3, "mode": "standard"}, connect_timeout=5, read_timeout=60),
            )
        return _clients[name]


def build_mime(data: dict, files: list) -> bytes:
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = data["from"]
    message["To"] = data["to"]
    message["Subject"] = data.get("subject") or ""
    for name, value in data.items():
        if name.startswith("h:") and value:
            message[name[2:]] = value
    if "Message-Id" not in message:
        message["Message-Id"] = make_msgid(domain=config.MAILGUN_DOMAIN or config.DOMAIN)
    message["Date"] = formatdate(localtime=False)
    message.set_content(data.get("text") or "")
    if data.get("html"):
        message.add_alternative(data["html"], subtype="html")
    for _, (name, content, content_type) in files:
        maintype, _, subtype = (content_type or "application/octet-stream").partition("/")
        message.add_attachment(content, maintype=maintype or "application", subtype=subtype or "octet-stream", filename=name)
    return message.as_bytes()


def send_raw(mime: bytes, destinations: list[str]) -> None:
    params = {"Content": {"Raw": {"Data": mime}}, "Destination": {"ToAddresses": destinations}}
    if config.SES_CONFIGURATION_SET:
        params["ConfigurationSetName"] = config.SES_CONFIGURATION_SET
    try:
        _client("sesv2").send_email(**params)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in PERMANENT_ERRORS:
            raise SesRejected(code)
        raise SesError(code or "ClientError")
    except BotoCoreError as exc:
        raise SesError(type(exc).__name__)


def clear_suppression(address: str) -> None:
    try:
        _client("sesv2").delete_suppressed_destination(EmailAddress=address)
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "NotFoundException":
            logger.error("Retrait de la liste de suppression SES impossible : %s", exc.response.get("Error", {}).get("Code"))
    except BotoCoreError as exc:
        logger.error("Retrait de la liste de suppression SES impossible : %s", type(exc).__name__)


def fetch_inbound(bucket: str, key: str) -> bytes:
    return _client("s3").get_object(Bucket=bucket, Key=key)["Body"].read()


def delete_inbound(bucket: str, key: str) -> None:
    try:
        _client("s3").delete_object(Bucket=bucket, Key=key)
    except (ClientError, BotoCoreError) as exc:
        logger.error("Suppression du message brut impossible : %s", type(exc).__name__)


def _status(receipt: dict, name: str) -> str:
    return str((receipt.get(name) or {}).get("status") or "").upper()


def trusted_headers(receipt: dict) -> list[tuple[str, str]]:
    headers = []
    spf = VERDICTS.get(_status(receipt, "spfVerdict"))
    if spf:
        headers.append(("X-Mailgun-Spf", spf))
    dkim = VERDICTS.get(_status(receipt, "dkimVerdict"))
    if dkim in ("Pass", "Fail"):
        headers.append(("X-Mailgun-Dkim-Check-Result", dkim))
    if _status(receipt, "spamVerdict") == "FAIL":
        headers += [("X-Mailgun-Sflag", "Yes"), ("X-Mailgun-Sscore", SPAM_SCORE)]
    return headers


def dmarc_pass(receipt: dict) -> bool:
    return _status(receipt, "dmarcVerdict") == "PASS"


def infected(receipt: dict) -> bool:
    return _status(receipt, "virusVerdict") == "FAIL"


def _content(part) -> str:
    try:
        return part.get_content()
    except (LookupError, ValueError):
        payload = part.get_payload(decode=True) or b""
        return payload.decode("utf-8", "replace")


def _attachment(part) -> tuple[str, bytes, str]:
    if part.get_content_maintype() == "message":
        inner = part.get_payload()
        content = (inner[0] if isinstance(inner, list) and inner else inner).as_bytes() if inner else b""
    else:
        content = part.get_payload(decode=True) or b""
    return part.get_filename() or "", content, part.get_content_type()


def parse_message(raw: bytes) -> ParsedMessage:
    message = message_from_bytes(raw, policy=policy.default)
    headers = [(name, " ".join(str(value).split())) for name, value in message.raw_items()][:RAW_HEADER_LIMIT]
    plain = message.get_body(preferencelist=("plain",))
    rich = message.get_body(preferencelist=("html",))
    return ParsedMessage(
        from_header=str(message.get("From", "") or ""),
        subject=str(message.get("Subject", "") or ""),
        message_id=str(message.get("Message-Id", "") or ""),
        text=_content(plain) if plain is not None else "",
        html=_content(rich) if rich is not None else "",
        headers=headers,
        attachments=[_attachment(part) for part in message.iter_attachments()],
    )


def delivery_events(notification: dict) -> list[dict]:
    kind = notification.get("eventType") or notification.get("notificationType")
    common = (notification.get("mail") or {}).get("commonHeaders") or {}
    message = {"headers": {"from": (common.get("from") or [""])[0], "to": ", ".join(common.get("to") or []), "subject": common.get("subject") or ""}}
    if kind == "Bounce":
        bounce = notification.get("bounce") or {}
        severity = "permanent" if bounce.get("bounceType") == "Permanent" else "temporary"
        recipients = [item.get("emailAddress", "") for item in bounce.get("bouncedRecipients") or []]
        return [{"event": "failed", "severity": severity, "reason": "bounce", "recipient": address, "message": message} for address in recipients]
    if kind == "Complaint":
        recipients = [item.get("emailAddress", "") for item in (notification.get("complaint") or {}).get("complainedRecipients") or []]
        return [{"event": "complained", "recipient": address, "message": message} for address in recipients]
    if kind == "Delivery":
        return [{"event": "delivered", "recipient": address, "message": message} for address in (notification.get("delivery") or {}).get("recipients") or []]
    return []
