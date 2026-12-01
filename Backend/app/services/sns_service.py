import base64
import json
import logging
import re
import threading
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

import httpx
from cryptography import x509
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding

logger = logging.getLogger("veilix.sns")

SNS_HOST = re.compile(r"^sns\.[a-z0-9-]+\.amazonaws\.com$")
MAX_MESSAGE_AGE = timedelta(hours=6)
NOTIFICATION_FIELDS = ("Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type")
SUBSCRIPTION_FIELDS = ("Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type")
SIGNATURE_HASHES = {"1": hashes.SHA1, "2": hashes.SHA256}

_lock = threading.Lock()
_certificates: dict[str, x509.Certificate] = {}


class InvalidMessage(Exception):
    pass


def _trusted_url(url: str, suffix: str = "") -> bool:
    parsed = urlparse(url or "")
    return parsed.scheme == "https" and bool(SNS_HOST.match(parsed.hostname or "")) and parsed.port in (None, 443) and parsed.path.endswith(suffix)


def _fetch_certificate(url: str) -> x509.Certificate:
    response = httpx.get(url, timeout=httpx.Timeout(10.0, connect=5.0))
    response.raise_for_status()
    return x509.load_pem_x509_certificate(response.content)


def _certificate(url: str) -> x509.Certificate:
    with _lock:
        cached = _certificates.get(url)
    if cached is not None:
        return cached
    certificate = _fetch_certificate(url)
    with _lock:
        _certificates[url] = certificate
    return certificate


def _canonical(message: dict) -> bytes:
    fields = NOTIFICATION_FIELDS if message.get("Type") == "Notification" else SUBSCRIPTION_FIELDS
    return "".join(f"{name}\n{message[name]}\n" for name in fields if name in message).encode("utf-8")


def _timestamp(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def verify(raw: bytes, topics: tuple[str, ...], now: datetime | None = None) -> dict:
    try:
        message = json.loads(raw)
    except ValueError:
        raise InvalidMessage("JSON invalide")
    if not isinstance(message, dict) or not all(isinstance(message.get(name), str) for name in ("Type", "MessageId", "TopicArn", "Timestamp", "Signature", "SigningCertURL")):
        raise InvalidMessage("champs manquants")
    if message["TopicArn"] not in [topic for topic in topics if topic]:
        raise InvalidMessage("sujet inconnu")
    algorithm = SIGNATURE_HASHES.get(str(message.get("SignatureVersion")))
    if algorithm is None:
        raise InvalidMessage("version de signature inconnue")
    if not _trusted_url(message["SigningCertURL"], ".pem"):
        raise InvalidMessage("certificat hors AWS")
    try:
        sent_at = _timestamp(message["Timestamp"])
    except ValueError:
        raise InvalidMessage("horodatage invalide")
    if abs((now or datetime.now(timezone.utc)) - sent_at) > MAX_MESSAGE_AGE:
        raise InvalidMessage("message trop ancien")
    try:
        signature = base64.b64decode(message["Signature"], validate=True)
        _certificate(message["SigningCertURL"]).public_key().verify(signature, _canonical(message), padding.PKCS1v15(), algorithm())
    except (InvalidSignature, ValueError, TypeError, httpx.HTTPError):
        raise InvalidMessage("signature invalide")
    return message


def confirm_subscription(message: dict) -> bool:
    url = message.get("SubscribeURL") or ""
    if message.get("Type") != "SubscriptionConfirmation" or not _trusted_url(url):
        return False
    try:
        httpx.get(url, timeout=httpx.Timeout(10.0, connect=5.0)).raise_for_status()
    except httpx.HTTPError as exc:
        logger.error("Confirmation de l'abonnement SNS impossible : %s", type(exc).__name__)
        return False
    logger.info("Abonnement SNS confirmé.")
    return True


def clear_cache() -> None:
    with _lock:
        _certificates.clear()
