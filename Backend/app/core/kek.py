import base64
import binascii
import os
import threading
from functools import lru_cache

import httpx
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core import config

LOCAL_PREFIX = "local1:"
LOCAL_BOUND_PREFIX = "local2:"
TRANSIT_PREFIX = "transit:"
TRANSIT_BOUND_PREFIX = "transit2:"
SCALEWAY_PREFIX = "scw:"
SCALEWAY_BOUND_PREFIX = "scw2:"
KEY_ID_SEPARATOR = "|"
LOCAL_INFO = b"veilix-kek-v1"
NONCE_BYTES = 12
TIMEOUT_SECONDS = 5.0
KEEPALIVE_SECONDS = 30.0
MAX_KEEPALIVE_CONNECTIONS = 4


class KekError(RuntimeError):
    pass


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def _unb64(data: str) -> bytes:
    try:
        return base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError) as error:
        raise KekError("Service de gestion des clés : réponse illisible.") from error


@lru_cache(maxsize=1)
def _local_kek() -> bytes:
    raw = (config.ENCRYPTION_KEY or "").strip()
    if not raw:
        raise KekError("ENCRYPTION_KEY manquante : impossible d'utiliser le fournisseur de clés local.")
    master = base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))
    if len(master) != 32:
        raise KekError("ENCRYPTION_KEY doit contenir 32 octets encodés en base64 url-safe.")
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=LOCAL_INFO).derive(master)


def _local_aad(context: str | None) -> bytes:
    return LOCAL_INFO if context is None else LOCAL_INFO + b"|" + context.encode()


def _local_wrap(dek: bytes, context: str | None) -> str:
    nonce = os.urandom(NONCE_BYTES)
    return base64.urlsafe_b64encode(nonce + AESGCM(_local_kek()).encrypt(nonce, dek, _local_aad(context))).decode()


def _local_unwrap(body: str, context: str | None) -> bytes:
    try:
        raw = base64.urlsafe_b64decode(body)
        return AESGCM(_local_kek()).decrypt(raw[:NONCE_BYTES], raw[NONCE_BYTES:], _local_aad(context))
    except (InvalidTag, binascii.Error, ValueError) as error:
        raise KekError("Clé de chiffrement locale incorrecte.") from error


_client: httpx.Client | None = None
_client_lock = threading.Lock()


def _http() -> httpx.Client:
    global _client
    with _client_lock:
        if _client is None:
            _client = httpx.Client(
                timeout=TIMEOUT_SECONDS,
                limits=httpx.Limits(max_keepalive_connections=MAX_KEEPALIVE_CONNECTIONS, keepalive_expiry=KEEPALIVE_SECONDS),
            )
        return _client


def _send(url: str, headers: dict, body: dict) -> httpx.Response:
    try:
        return _http().post(url, headers=headers, json=body, timeout=TIMEOUT_SECONDS)
    except httpx.TimeoutException:
        raise
    except httpx.TransportError:
        return _http().post(url, headers=headers, json=body, timeout=TIMEOUT_SECONDS)


def _post(url: str, headers: dict, body: dict) -> dict:
    try:
        response = _send(url, headers, body)
    except httpx.HTTPError as error:
        raise KekError("Service de gestion des clés injoignable.") from error
    if response.status_code != 200:
        raise KekError(f"Service de gestion des clés : réponse {response.status_code}.")
    try:
        data = response.json()
    except ValueError as error:
        raise KekError("Service de gestion des clés : réponse illisible.") from error
    if not isinstance(data, dict):
        raise KekError("Service de gestion des clés : réponse illisible.")
    return data


def _field(data: dict, *path: str) -> str:
    value = data
    for name in path:
        value = value.get(name) if isinstance(value, dict) else None
    if not isinstance(value, str) or not value:
        raise KekError("Service de gestion des clés : réponse incomplète.")
    return value


def _with_context(body: dict, context: str | None) -> dict:
    if context is not None:
        body["associated_data"] = _b64(context.encode())
    return body


def _transit_url(operation: str) -> str:
    return f"{config.KEK_TRANSIT_ADDR}/v1/{config.KEK_TRANSIT_MOUNT}/{operation}/{config.KEK_TRANSIT_KEY}"


def _transit_headers() -> dict:
    return {"X-Vault-Token": config.KEK_TRANSIT_TOKEN}


def _transit_wrap(dek: bytes, context: str | None) -> str:
    data = _post(_transit_url("encrypt"), _transit_headers(), _with_context({"plaintext": _b64(dek)}, context))
    return _field(data, "data", "ciphertext")


def _transit_unwrap(body: str, context: str | None) -> bytes:
    data = _post(_transit_url("decrypt"), _transit_headers(), _with_context({"ciphertext": body}, context))
    return _unb64(_field(data, "data", "plaintext"))


def _scaleway_url(operation: str, key_id: str) -> str:
    return f"{config.KEK_SCALEWAY_API}/key-manager/v1alpha1/regions/{config.KEK_SCALEWAY_REGION}/keys/{key_id}/{operation}"


def _scaleway_headers() -> dict:
    return {"X-Auth-Token": config.KEK_SCALEWAY_SECRET_KEY}


def _scaleway_wrap(dek: bytes, context: str | None) -> str:
    key_id = config.KEK_SCALEWAY_KEY_ID
    data = _post(_scaleway_url("encrypt", key_id), _scaleway_headers(), _with_context({"plaintext": _b64(dek)}, context))
    ciphertext = _field(data, "ciphertext")
    return f"{key_id}{KEY_ID_SEPARATOR}{ciphertext}" if config.KEK_SCALEWAY_PREVIOUS_KEY_ID else ciphertext


def _scaleway_parts(body: str) -> tuple[str, str]:
    key_id, separator, ciphertext = body.rpartition(KEY_ID_SEPARATOR)
    if separator:
        return key_id, ciphertext
    return config.KEK_SCALEWAY_PREVIOUS_KEY_ID or config.KEK_SCALEWAY_KEY_ID, body


def _scaleway_unwrap(body: str, context: str | None) -> bytes:
    key_id, ciphertext = _scaleway_parts(body)
    if key_id not in (config.KEK_SCALEWAY_KEY_ID, config.KEK_SCALEWAY_PREVIOUS_KEY_ID):
        raise KekError("Clé enveloppée par une clé maîtresse Scaleway inconnue.")
    data = _post(_scaleway_url("decrypt", key_id), _scaleway_headers(), _with_context({"ciphertext": ciphertext}, context))
    return _unb64(_field(data, "plaintext"))


WRAPPERS = {"local": _local_wrap, "transit": _transit_wrap, "scaleway": _scaleway_wrap}
UNWRAPPERS = {"local": _local_unwrap, "transit": _transit_unwrap, "scaleway": _scaleway_unwrap}
PREFIXES = {
    "local": (LOCAL_PREFIX, LOCAL_BOUND_PREFIX),
    "transit": (TRANSIT_PREFIX, TRANSIT_BOUND_PREFIX),
    "scaleway": (SCALEWAY_PREFIX, SCALEWAY_BOUND_PREFIX),
}


def _parse(wrapped: str) -> tuple[str, bool, str] | None:
    for name, prefixes in PREFIXES.items():
        for bound, prefix in enumerate(prefixes):
            if wrapped.startswith(prefix):
                return name, bool(bound), wrapped[len(prefix):]
    return None


def provider_of(wrapped: str) -> str | None:
    parsed = _parse(wrapped)
    return parsed[0] if parsed else None


def is_bound(wrapped: str | None) -> bool:
    parsed = _parse(wrapped or "")
    return bool(parsed and parsed[1])


def uses_current_key(wrapped: str) -> bool:
    parsed = _parse(wrapped)
    if parsed is None or parsed[0] != "scaleway":
        return True
    return _scaleway_parts(parsed[2])[0] == config.KEK_SCALEWAY_KEY_ID


def wrap(dek: bytes, provider: str | None = None, context: str | None = None) -> str:
    name = provider or config.KEK_PROVIDER
    return PREFIXES[name][context is not None] + WRAPPERS[name](dek, context)


def unwrap(wrapped: str, context: str | None = None, *, migration: bool = False) -> bytes:
    parsed = _parse(wrapped)
    if parsed is None:
        raise KekError("Format de clé enveloppée inconnu.")
    provider, bound, body = parsed
    if not migration and config.APP_ENV == "production" and provider != config.KEK_PROVIDER:
        raise KekError("Clé enveloppée par un autre fournisseur que celui configuré.")
    if not migration and not bound and config.ENCRYPTION_BOUND_ONLY:
        raise KekError("Clé enveloppée sans lien à son compte refusée.")
    if bound and context is None:
        raise KekError("Contexte manquant pour une clé enveloppée liée à son compte.")
    return UNWRAPPERS[provider](body, context if bound else None)
