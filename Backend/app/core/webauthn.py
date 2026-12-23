import base64
import binascii
import hashlib
import hmac
import json
from dataclasses import dataclass

from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, padding, rsa

ES256 = -7
EDDSA = -8
RS256 = -257
SUPPORTED_ALGORITHMS = (ES256, EDDSA, RS256)
MIN_RSA_BITS = 2048
FLAG_USER_PRESENT = 0x01
FLAG_USER_VERIFIED = 0x04
AUTHENTICATOR_DATA_MIN = 37


class WebauthnError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class ClientData:
    challenge: str
    origin: str
    type: str
    cross_origin: bool


def b64url_decode(value: str) -> bytes:
    try:
        return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))
    except (binascii.Error, ValueError):
        raise WebauthnError("PASSKEY_ENCODING")


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def load_public_key(encoded: str, alg: int):
    if alg not in SUPPORTED_ALGORITHMS:
        raise WebauthnError("PASSKEY_ALGORITHM")
    try:
        key = serialization.load_der_public_key(b64url_decode(encoded))
    except (ValueError, UnsupportedAlgorithm, WebauthnError):
        raise WebauthnError("PASSKEY_PUBLIC_KEY")
    if alg == ES256 and isinstance(key, ec.EllipticCurvePublicKey) and isinstance(key.curve, ec.SECP256R1):
        return key
    if alg == EDDSA and isinstance(key, ed25519.Ed25519PublicKey):
        return key
    if alg == RS256 and isinstance(key, rsa.RSAPublicKey) and key.key_size >= MIN_RSA_BITS:
        return key
    raise WebauthnError("PASSKEY_PUBLIC_KEY")


def parse_client_data(raw: bytes) -> ClientData:
    try:
        data = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise WebauthnError("PASSKEY_CLIENT_DATA")
    if not isinstance(data, dict):
        raise WebauthnError("PASSKEY_CLIENT_DATA")
    challenge, origin, kind = data.get("challenge"), data.get("origin"), data.get("type")
    if not all(isinstance(value, str) for value in (challenge, origin, kind)):
        raise WebauthnError("PASSKEY_CLIENT_DATA")
    try:
        "".join((challenge, origin, kind)).encode("utf-8")
    except UnicodeEncodeError:
        raise WebauthnError("PASSKEY_CLIENT_DATA")
    return ClientData(challenge=challenge, origin=origin, type=kind, cross_origin=data.get("crossOrigin") is True)


def check_client_data(client: ClientData, expected_origin: str) -> None:
    if client.type != "webauthn.get":
        raise WebauthnError("PASSKEY_TYPE")
    if client.cross_origin or not hmac.compare_digest(client.origin.encode(), expected_origin.encode()):
        raise WebauthnError("PASSKEY_ORIGIN")


def verify_assertion(public_key: str, alg: int, client_data_raw: bytes, authenticator_data: bytes, signature: bytes, rp_id: str, require_user_verification: bool = True) -> int:
    if len(authenticator_data) < AUTHENTICATOR_DATA_MIN:
        raise WebauthnError("PASSKEY_AUTHENTICATOR_DATA")
    if not hmac.compare_digest(authenticator_data[:32], hashlib.sha256(rp_id.encode()).digest()):
        raise WebauthnError("PASSKEY_RP_ID")
    flags = authenticator_data[32]
    if not flags & FLAG_USER_PRESENT:
        raise WebauthnError("PASSKEY_USER_PRESENCE")
    if require_user_verification and not flags & FLAG_USER_VERIFIED:
        raise WebauthnError("PASSKEY_USER_VERIFICATION")
    key = load_public_key(public_key, alg)
    signed = authenticator_data + hashlib.sha256(client_data_raw).digest()
    try:
        if alg == ES256:
            key.verify(signature, signed, ec.ECDSA(hashes.SHA256()))
        elif alg == EDDSA:
            key.verify(signature, signed)
        else:
            key.verify(signature, signed, padding.PKCS1v15(), hashes.SHA256())
    except (InvalidSignature, ValueError):
        raise WebauthnError("PASSKEY_SIGNATURE")
    return int.from_bytes(authenticator_data[33:37], "big")


def counter_is_valid(stored: int, received: int) -> bool:
    if received == 0:
        return True
    return received > stored
