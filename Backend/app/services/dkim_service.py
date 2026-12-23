import base64
import hashlib
import re
import time
from dataclasses import dataclass

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

SELECTOR = "veilix"
KEY_SIZE = 2048
SIGNED_HEADERS = (
    "from", "sender", "reply-to", "subject", "date", "message-id", "to", "cc",
    "mime-version", "content-type", "content-transfer-encoding", "content-disposition",
    "in-reply-to", "references", "list-id", "list-unsubscribe", "list-unsubscribe-post", "autocrypt",
)
OVERSIGNED_HEADERS = ("from", "subject", "reply-to", "to", "cc", "date", "message-id")
_LINE_END = re.compile(rb"\r\n|\n|\r")
_WSP = re.compile(rb"[ \t]+")


@dataclass(frozen=True)
class Signer:
    domain: str
    selector: str
    private_key: str
    owner: int = 0


def generate_key() -> tuple[str, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=KEY_SIZE)
    private_pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    return private_pem, public_value(private_pem)


def public_value(private_pem: str) -> str:
    key = serialization.load_pem_private_key(private_pem.encode(), password=None)
    der = key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    return base64.b64encode(der).decode()


def dns_record(public_key: str) -> str:
    return f"v=DKIM1; k=rsa; p={public_key}"


def published_keys(values: list[str]) -> list[str]:
    keys = []
    for value in values:
        tags = {}
        for part in value.split(";"):
            name, _, content = part.strip().partition("=")
            if name:
                tags[name.strip().lower()] = "".join(content.split())
        hashes = tags.get("h", "sha256").lower().split(":")
        if tags.get("v", "DKIM1") == "DKIM1" and tags.get("k", "rsa").lower() == "rsa" and "sha256" in hashes and tags.get("p"):
            keys.append(tags["p"])
    return keys


def published_key(values: list[str]) -> str | None:
    keys = published_keys(values)
    return keys[0] if keys else None


def _split(raw: bytes) -> tuple[list[bytes], bytes]:
    normalized = _LINE_END.sub(b"\r\n", raw)
    head, separator, body = normalized.partition(b"\r\n\r\n")
    if not separator:
        head, body = normalized.removesuffix(b"\r\n"), b""
    lines = head.split(b"\r\n")
    fields: list[bytes] = []
    for line in lines:
        if line[:1] in (b" ", b"\t") and fields:
            fields[-1] += b"\r\n" + line
        elif line:
            fields.append(line)
    return fields, body


def _canonical_body(body: bytes) -> bytes:
    lines = [_WSP.sub(b" ", line).rstrip(b" ") for line in body.split(b"\r\n")]
    while lines and lines[-1] == b"":
        lines.pop()
    return b"".join(line + b"\r\n" for line in lines)


def _canonical_header(field: bytes) -> bytes:
    name, _, value = field.partition(b":")
    value = _WSP.sub(b" ", value.replace(b"\r\n", b"")).strip(b" ")
    return name.strip().lower() + b":" + value


def sign(raw: bytes, signer: Signer, now: int | None = None) -> bytes:
    fields, body = _split(raw)
    body_hash = base64.b64encode(hashlib.sha256(_canonical_body(body)).digest()).decode()
    by_name: dict[bytes, list[bytes]] = {}
    for field in fields:
        by_name.setdefault(field.partition(b":")[0].strip().lower(), []).append(field)
    names: list[str] = []
    selected: list[bytes] = []
    for name in SIGNED_HEADERS:
        instances = list(by_name.get(name.encode(), []))
        while instances:
            selected.append(_canonical_header(instances.pop()) + b"\r\n")
            names.append(name)
        if name in OVERSIGNED_HEADERS:
            names.append(name)
    tags = (
        f"v=1; a=rsa-sha256; c=relaxed/relaxed; d={signer.domain}; s={signer.selector}; "
        f"t={int(time.time()) if now is None else now}; h={':'.join(names)}; bh={body_hash}; b="
    )
    signed = b"".join(selected) + _canonical_header(f"DKIM-Signature: {tags}".encode())
    key = serialization.load_pem_private_key(signer.private_key.encode(), password=None)
    signature = base64.b64encode(key.sign(signed, padding.PKCS1v15(), hashes.SHA256())).decode()
    folded = "\r\n\t".join(signature[index:index + 72] for index in range(0, len(signature), 72))
    header = f"DKIM-Signature: {tags}\r\n\t{folded}\r\n".encode()
    return header + b"\r\n".join(fields) + b"\r\n\r\n" + body
