import re
from dataclasses import dataclass, field
from email import message_from_bytes, policy
from email.message import EmailMessage, Message
from email.utils import formatdate, make_msgid

from app.core import config

OMITTED_HEADERS = {"message-id", "from", "to", "subject", "date", "mime-version", "content-type", "content-transfer-encoding"}
MIME_TOKEN = re.compile(r"^[A-Za-z0-9!#$&^_.+-]{1,64}$")
MAX_PART_DELIMITERS = 10000


class Unparseable(ValueError):
    pass


@dataclass
class ParsedMessage:
    message: Message
    subject: str = ""
    from_header: str = ""
    text: str = ""
    html: str = ""
    attachments: list[tuple[str, bytes, str]] = field(default_factory=list)


def _content_type(value: str | None) -> tuple[str, str]:
    maintype, _, subtype = (value or "").split(";")[0].strip().lower().partition("/")
    if maintype in ("multipart", "message") or not (MIME_TOKEN.match(maintype) and MIME_TOKEN.match(subtype)):
        return "application", "octet-stream"
    return maintype, subtype


def build_mime(data: dict, files: list | None = None) -> bytes:
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = data["from"]
    message["To"] = data["to"]
    message["Subject"] = data.get("subject") or ""
    message["Date"] = formatdate()
    message["Message-ID"] = data.get("h:Message-Id") or make_msgid(domain=config.SENDING_DOMAIN or config.DOMAIN)
    message["MIME-Version"] = "1.0"
    for key, value in data.items():
        if key.startswith("h:") and key[2:].strip().lower() not in OMITTED_HEADERS:
            message[key[2:]] = value
    message.set_content(data.get("text") or "")
    if data.get("html"):
        message.add_alternative(data["html"], subtype="html")
    for _, (name, content, content_type) in files or []:
        maintype, subtype = _content_type(content_type)
        message.add_attachment(content, maintype=maintype, subtype=subtype, filename=name)
    return message.as_bytes()


def _text_of(part: Message | None) -> str:
    if part is None:
        return ""
    try:
        return part.get_content()
    except (LookupError, ValueError, AssertionError):
        payload = part.get_payload(decode=True) or b""
        return payload.decode("utf-8", "replace")


def _message_bytes(part: Message) -> bytes:
    try:
        return part.as_bytes()
    except Exception:
        return part.as_bytes(policy=policy.compat32)


def _attachments(message: Message, skipped: tuple) -> list[tuple[str, bytes, str]]:
    found = []

    def visit(part: Message) -> None:
        if any(part is item for item in skipped):
            return
        content_type = part.get_content_type()
        if content_type.startswith("message/"):
            inner = part.get_payload()
            content = _message_bytes(inner[0] if isinstance(inner, list) and inner else part)
            found.append((part.get_filename() or f"message-{len(found) + 1}.eml", content, "application/octet-stream"))
            return
        if part.is_multipart():
            for child in part.iter_parts():
                visit(child)
            return
        content = part.get_payload(decode=True) or b""
        found.append((part.get_filename() or "", content, content_type))

    visit(message)
    return found


def parse_message(raw: bytes) -> ParsedMessage:
    if raw.count(b"\n--") > MAX_PART_DELIMITERS:
        raise Unparseable("trop de parties MIME")
    try:
        message = message_from_bytes(raw, policy=policy.default)
        text_part = message.get_body(("plain",))
        html_part = message.get_body(("html",))
        return ParsedMessage(
            message=message,
            subject=str(message.get("Subject", "") or ""),
            from_header=str(message.get("From", "") or ""),
            text=_text_of(text_part),
            html=_text_of(html_part),
            attachments=_attachments(message, (text_part, html_part)),
        )
    except RecursionError:
        raise Unparseable("imbrication MIME trop profonde") from None
