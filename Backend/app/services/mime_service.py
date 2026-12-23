import base64
import binascii
import mimetypes
import quopri
import re
from dataclasses import dataclass, field
from email import errors, message_from_bytes, policy
from email.header import decode_header, make_header
from email.headerregistry import Address
from email.message import EmailMessage, Message
from email.utils import formatdate, make_msgid, parseaddr

import idna

from app.core import config

OMITTED_HEADERS = {"message-id", "from", "to", "subject", "date", "mime-version", "content-type", "content-transfer-encoding"}
MIME_TOKEN = re.compile(r"^[A-Za-z0-9!#$&^_.+-]{1,64}$")
MAX_PART_DELIMITERS = 10000
MAX_HEADER_FIELDS = 10_000
CROWDED_HEAD = re.compile(rb"(?:(?:[!-9;-~]*+:|From )[^\n]*+\n(?:[ \t][^\n]*+\n)*+){%d}" % MAX_HEADER_FIELDS)
MAX_BOUNDARY_WORK = 8_000_000
MAX_STATUS_LINES = 20_000
PARSED_FIELD = re.compile(rb"(?im)^content-(?:type|transfer-encoding)[ \t]*+:[^\n]*+(?:\n[ \t][^\n]*+)*+")
MAX_STRUCTURED_HEADER_BYTES = 4096
MAX_STRUCTURED_HEADERS_BYTES = 32 * 1024
STRUCTURED_HEADER = re.compile(rb"(?im)^(?:content-type|content-disposition|content-transfer-encoding|content-id|message-id|from|subject)[ \t]*+:")
LINE_BREAKS = re.compile(r"[\r\n]+")
CONTENT_ID = re.compile(r"^[!-;=?-~]{1,200}$")
CALENDAR_METHOD = re.compile(r"^[A-Za-z-]{1,20}$")
MESSAGE_ID = re.compile(r"^<[!-;=?-~]{1,200}>$")
ENCRYPTED_TYPES = {("multipart", "encrypted"), ("application", "pkcs7-mime"), ("application", "x-pkcs7-mime")}
MAX_ENCRYPTED_TYPE = 512


class Part(tuple):
    content_id: str | None
    method: str | None

    def __new__(cls, name: str, content: bytes, content_type: str, content_id: str | None = None, method: str | None = None):
        part = super().__new__(cls, (name, content, content_type))
        part.content_id = content_id
        part.method = method
        return part


def replaced(item: tuple, name: str | None = None, content: bytes | None = None) -> tuple:
    name = item[0] if name is None else name
    content = item[1] if content is None else content
    if isinstance(item, Part):
        return Part(name, content, item[2], item.content_id, item.method)
    return (name, content, item[2])


def without_method(item: tuple) -> tuple:
    if isinstance(item, Part) and item.method:
        return Part(item[0], item[1], item[2], item.content_id, None)
    return item


def fallback_name(index: int, content_type: str | None) -> str:
    maintype, subtype = _content_type(content_type)
    extension = ".ics" if (maintype, subtype) == ("text", "calendar") else mimetypes.guess_extension(f"{maintype}/{subtype}", strict=False)
    if (maintype, subtype) == ("application", "octet-stream"):
        extension = None
    return f"piece-{index}{extension or ''}"


def clean_message_id(value: str | None) -> str | None:
    value = "".join((value or "").split())
    return value if MESSAGE_ID.match(value) and value.count("@") == 1 else None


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
    encrypted: tuple[str, str | None, str] | None = None


def _content_type(value: str | None) -> tuple[str, str]:
    maintype, _, subtype = (value or "").split(";")[0].strip().lower().partition("/")
    if maintype in ("multipart", "message") or not (MIME_TOKEN.match(maintype) and MIME_TOKEN.match(subtype)):
        return "application", "octet-stream"
    return maintype, subtype


def message_id_domain(sender: str | None) -> str:
    domain = parseaddr(sender or "")[1].rpartition("@")[2].strip().lower().rstrip(".")
    if domain and domain == config.SYSTEM_DOMAIN:
        return domain
    return config.SENDING_DOMAIN or config.DOMAIN


def _sender(value: str) -> str | Address:
    name, address = parseaddr(value or "")
    if not name or not address:
        return value
    if value.lstrip().startswith("=?"):
        try:
            name = str(make_header(decode_header(name)))
        except (LookupError, ValueError, UnicodeError):
            return value
    try:
        return Address(display_name=name, addr_spec=address)
    except (ValueError, IndexError, TypeError):
        return value


def _ascii_domain(value: str) -> str | Address:
    name, address = parseaddr(value or "")
    local, at, domain = address.rpartition("@")
    if not at or domain.isascii():
        return value
    try:
        return Address(display_name=name, addr_spec=f"{local}@{idna.encode(domain.rstrip('.'), uts46=True).decode('ascii')}")
    except (idna.IDNAError, UnicodeError, ValueError, IndexError, TypeError):
        return value


def build_mime(data: dict, files: list | None = None) -> bytes:
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = _sender(data["from"])
    message["To"] = _ascii_domain(data["to"])
    message["Subject"] = data.get("subject") or ""
    message["Date"] = data.get("_date") or formatdate()
    message["Message-ID"] = data.get("h:Message-Id") or make_msgid(domain=message_id_domain(data["from"]))
    message["MIME-Version"] = "1.0"
    for key, value in data.items():
        if key.startswith("h:") and key[2:].strip().lower() not in OMITTED_HEADERS:
            message[key[2:]] = value
    encrypted = data.get("_encrypted")
    if encrypted:
        content_type, transfer_encoding, body = encrypted
        message["Content-Type"] = content_type
        if transfer_encoding:
            message["Content-Transfer-Encoding"] = transfer_encoding
        message.set_payload(body)
        try:
            return message.as_bytes()
        except errors.HeaderWriteError:
            return message.as_bytes(policy=policy.SMTPUTF8)
    message.set_content(data.get("text") or "")
    if data.get("html"):
        message.add_alternative(data["html"], subtype="html")
    duplicates = set()
    for position, (kind, item) in enumerate(files or []):
        method = getattr(item, "method", None)
        if kind == "attachment" and method and _content_type(item[2]) == ("text", "calendar"):
            message.add_alternative(item[1].decode("utf-8", "replace"), subtype="calendar", params={"method": method})
            if any(other is not item and other[1] == item[1] and not getattr(other, "method", None) for _, other in files):
                duplicates.add(position)
    inline = [item for kind, item in files or [] if kind == "inline" and getattr(item, "content_id", None)]
    html_part = message.get_body(("html",)) if inline and data.get("html") else None
    for position, (kind, item) in enumerate(files or []):
        if position in duplicates:
            continue
        name, content, content_type = item
        maintype, subtype = _content_type(content_type)
        if html_part is not None and kind == "inline" and getattr(item, "content_id", None):
            html_part.add_related(content, maintype=maintype, subtype=subtype, cid=f"<{item.content_id}>", filename=name, disposition="inline")
            continue
        message.add_attachment(content, maintype=maintype, subtype=subtype, filename=name)
    try:
        return message.as_bytes()
    except errors.HeaderWriteError:
        return message.as_bytes(policy=policy.SMTPUTF8)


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


def _decoded_message(content: bytes, encoding: str) -> bytes:
    encoding = encoding.strip().lower()
    try:
        if encoding == "base64":
            return base64.b64decode(b"".join(content.split()))
        if encoding == "quoted-printable":
            return quopri.decodestring(content.lstrip(b"\r\n"))
    except (binascii.Error, ValueError):
        return content
    return content


def _attachments(message: Message, skipped: tuple) -> list[tuple[str, bytes, str]]:
    found = []

    def visit(part: Message) -> None:
        if any(part is item for item in skipped):
            return
        content_type = part.get_content_type()
        if content_type.startswith("message/"):
            inner = part.get_payload()
            content = _message_bytes(inner[0] if isinstance(inner, list) and inner else part)
            content = _decoded_message(content, str(part.get("Content-Transfer-Encoding", "") or ""))
            found.append((part.get_filename() or f"message-{len(found) + 1}.eml", content, "application/octet-stream"))
            return
        if part.is_multipart():
            for child in part.iter_parts():
                visit(child)
            return
        content = part.get_payload(decode=True) or b""
        content_id = "".join(str(part.get("Content-ID", "") or "").split()).strip("<>")
        method = str(part.get_param("method") or "") if content_type == "text/calendar" else ""
        found.append(Part(
            part.get_filename() or "",
            content,
            content_type,
            content_id if CONTENT_ID.match(content_id) else None,
            method.upper() if CALENDAR_METHOD.match(method) else None,
        ))

    visit(message)
    return found


def _header(message: Message, name: str) -> str:
    try:
        return LINE_BREAKS.sub(" ", str(message.get(name, "") or ""))
    except (ValueError, TypeError, IndexError, AttributeError, KeyError):
        raw = next((value for key, value in message.raw_items() if key.strip().lower() == name.lower()), "")
        try:
            decoded = str(make_header(decode_header(str(raw))))
        except (ValueError, LookupError, UnicodeError):
            decoded = str(raw)
        return LINE_BREAKS.sub(" ", decoded)


def _field_end(raw: bytes, position: int, limit: int) -> int:
    while True:
        end = raw.find(b"\n", position)
        if end < 0:
            return len(raw)
        if raw[end + 1:end + 2] not in (b" ", b"\t") or end > limit:
            return end
        position = end + 1


def _unix_lines(raw: bytes) -> bytes:
    return raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n") if b"\r" in raw else raw


def oversized_headers(raw: bytes) -> bool:
    raw = _unix_lines(raw)
    total = 0
    for match in STRUCTURED_HEADER.finditer(raw):
        length = _field_end(raw, match.end(), match.start() + MAX_STRUCTURED_HEADER_BYTES) - match.start()
        total += length
        if length > MAX_STRUCTURED_HEADER_BYTES or total > MAX_STRUCTURED_HEADERS_BYTES:
            return True
    return False


def _pgp_structure(message: Message) -> bool:
    if str(message.get_param("protocol") or "").lower() != "application/pgp-encrypted":
        return False
    parts = list(message.iter_parts())
    if [part.get_content_type() for part in parts] != ["application/pgp-encrypted", "application/octet-stream"]:
        return False
    armor = (parts[1].get_payload(decode=True) or b"").strip()
    return armor.startswith(b"-----BEGIN PGP MESSAGE-----") and armor.endswith(b"-----END PGP MESSAGE-----") and armor.count(b"-----BEGIN") == 1


def _encrypted_body(message: Message, raw: bytes) -> tuple[str, str | None, str] | None:
    if (message.get_content_maintype(), message.get_content_subtype()) not in ENCRYPTED_TYPES:
        return None
    if message.get_content_maintype() == "application" and str(message.get_param("smime-type") or "").lower() != "enveloped-data":
        return None
    content_type = LINE_BREAKS.sub(" ", str(message.get("Content-Type", "") or "")).strip()
    if not content_type or len(content_type) > MAX_ENCRYPTED_TYPE or not content_type.isascii():
        return None
    if message.get_content_maintype() == "application" and str(message.get("Content-Transfer-Encoding", "") or "").strip().lower() != "base64":
        return None
    if message.get_content_maintype() == "multipart" and not _pgp_structure(message):
        return None
    separator = min((index for index in (raw.find(b"\r\n\r\n"), raw.find(b"\n\n")) if index >= 0), default=-1)
    if separator < 0:
        return None
    body = raw[separator:].lstrip(b"\r\n")
    try:
        text = body.decode("ascii")
    except UnicodeDecodeError:
        return None
    lines = "\r\n".join(text.splitlines()) + "\r\n"
    return content_type, "base64" if message.get_content_maintype() == "application" else None, lines


def parsed_fields(raw: bytes) -> list[bytes]:
    return [field.lower() for field in PARSED_FIELD.findall(_unix_lines(raw))]


def _declares(field: bytes, kind: str) -> bool:
    if kind.encode() in field:
        return True
    if b"=?" not in field or not field.startswith(b"content-type"):
        return False
    return message_from_bytes(field + b"\n\n", policy=policy.default).get_content_type().find(kind) >= 0


def boundaries(fields: list[bytes]) -> int:
    return sum(b"boundary" in field or _declares(field, "multipart") for field in fields)


def status_lines(raw: bytes, fields: list[bytes]) -> int:
    if not any(_declares(field, "delivery-status") for field in fields):
        return 0
    return 2 * _unix_lines(raw).count(b"\n\n")


def check_structure(raw: bytes) -> None:
    lines = _unix_lines(raw)
    if CROWDED_HEAD.match(lines):
        raise Unparseable("en-têtes trop nombreux")
    if lines.count(b"\n--") > MAX_PART_DELIMITERS:
        raise Unparseable("trop de parties MIME")
    if oversized_headers(lines):
        raise Unparseable("en-têtes MIME démesurés")
    fields = parsed_fields(lines)
    if status_lines(lines, fields) > MAX_STATUS_LINES:
        raise Unparseable("avis de remise démesuré")
    if boundaries(fields) * lines.count(b"\n") > MAX_BOUNDARY_WORK:
        raise Unparseable("imbrication MIME démesurée")


def parse_message(raw: bytes) -> ParsedMessage:
    check_structure(raw)
    try:
        message = message_from_bytes(raw, policy=policy.default)
        text_part = message.get_body(("plain",))
        html_part = message.get_body(("html",))
        return ParsedMessage(
            message=message,
            subject=_header(message, "Subject"),
            from_header=_header(message, "From"),
            text=_text_of(text_part),
            html=_text_of(html_part),
            attachments=_attachments(message, (text_part, html_part)),
            encrypted=_encrypted_body(message, raw),
        )
    except RecursionError:
        raise Unparseable("imbrication MIME trop profonde") from None
    except Exception as exc:
        raise Unparseable(f"structure MIME illisible ({type(exc).__name__})") from None


BODY_TAG = re.compile(r"<body(?![A-Za-z0-9_-])", re.IGNORECASE)


def body_open_end(html: str) -> int | None:
    opening = BODY_TAG.search(html)
    if opening is None:
        return None
    end = html.find(">", opening.end())
    return None if end < 0 else end + 1
