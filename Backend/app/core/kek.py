import base64
import binascii
import os
from functools import lru_cache

import httpx
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.core import config

LOCAL_PREFIX = "local1:"
TRANSIT_PREFIX = "transit:"
SCALEWAY_PREFIX = "scw:"
LOCAL_INFO = b"veilix-kek-v1"
NONCE_BYTES = 12
TIMEOUT_SECONDS = 5.0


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


def _local_wrap(dek: bytes) -> str:
    nonce = os.urandom(NONCE_BYTES)
    return LOCAL_PREFIX + base64.urlsafe_b64encode(nonce + AESGCM(_local_kek()).encrypt(nonce, dek, LOCAL_INFO)).decode()


def _local_unwrap(wrapped: str) -> bytes:
    raw = base64.urlsafe_b64decode(wrapped[len(LOCAL_PREFIX):])
    try:
        return AESGCM(_local_kek()).decrypt(raw[:NONCE_BYTES], raw[NONCE_BYTES:], LOCAL_INFO)
    except InvalidTag as error:
        raise KekError("Clé de chiffrement locale incorrecte.") from error


def _post(url: str, headers: dict, body: dict) -> dict:
    try:
        response = httpx.post(url, headers=headers, json=body, timeout=TIMEOUT_SECONDS)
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


def _transit_url(operation: str) -> str:
    return f"{config.KEK_TRANSIT_ADDR}/v1/{config.KEK_TRANSIT_MOUNT}/{operation}/{config.KEK_TRANSIT_KEY}"


def _transit_headers() -> dict:
    return {"X-Vault-Token": config.KEK_TRANSIT_TOKEN}


def _transit_wrap(dek: bytes) -> str:
    data = _post(_transit_url("encrypt"), _transit_headers(), {"plaintext": _b64(dek)})
    return TRANSIT_PREFIX + _field(data, "data", "ciphertext")


def _transit_unwrap(wrapped: str) -> bytes:
    data = _post(_transit_url("decrypt"), _transit_headers(), {"ciphertext": wrapped[len(TRANSIT_PREFIX):]})
    return _unb64(_field(data, "data", "plaintext"))


def _scaleway_url(operation: str) -> str:
    return f"{config.KEK_SCALEWAY_API}/key-manager/v1alpha1/regions/{config.KEK_SCALEWAY_REGION}/keys/{config.KEK_SCALEWAY_KEY_ID}/{operation}"


def _scaleway_headers() -> dict:
    return {"X-Auth-Token": config.KEK_SCALEWAY_SECRET_KEY}


def _scaleway_wrap(dek: bytes) -> str:
    data = _post(_scaleway_url("encrypt"), _scaleway_headers(), {"plaintext": _b64(dek)})
    return SCALEWAY_PREFIX + _field(data, "ciphertext")


def _scaleway_unwrap(wrapped: str) -> bytes:
    data = _post(_scaleway_url("decrypt"), _scaleway_headers(), {"ciphertext": wrapped[len(SCALEWAY_PREFIX):]})
    return _unb64(_field(data, "plaintext"))


WRAPPERS = {"local": _local_wrap, "transit": _transit_wrap, "scaleway": _scaleway_wrap}
UNWRAPPERS = ((LOCAL_PREFIX, _local_unwrap), (TRANSIT_PREFIX, _transit_unwrap), (SCALEWAY_PREFIX, _scaleway_unwrap))


def provider_of(wrapped: str) -> str | None:
    for name, (prefix, _) in zip(("local", "transit", "scaleway"), UNWRAPPERS):
        if wrapped.startswith(prefix):
            return name
    return None


def wrap(dek: bytes, provider: str | None = None) -> str:
    return WRAPPERS[provider or config.KEK_PROVIDER](dek)


def unwrap(wrapped: str, *, migration: bool = False) -> bytes:
    provider = provider_of(wrapped)
    if provider is None:
        raise KekError("Format de clé enveloppée inconnu.")
    if config.APP_ENV == "production" and provider != config.KEK_PROVIDER and not migration:
        raise KekError("Clé enveloppée par un autre fournisseur que celui configuré.")
    for prefix, unwrapper in UNWRAPPERS:
        if wrapped.startswith(prefix):
            return unwrapper(wrapped)
    raise KekError("Format de clé enveloppée inconnu.")
