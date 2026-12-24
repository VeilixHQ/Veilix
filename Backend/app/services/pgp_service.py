import html as html_lib
import logging
import re
from datetime import datetime, timezone
from email.message import EmailMessage
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.policy import SMTP
from email.utils import formatdate, make_msgid, parseaddr

from fastapi import HTTPException
from sqlalchemy.orm import Session, object_session

from app.core.envelope import PGP_FINGERPRINT, PGP_PUBLIC_KEY, seal, unseal
from app.models.key import Key
from app.plans import get_effective_plan, has_pack_features
from app.services import mime_service
from app.services.key_service import lock_account

logger = logging.getLogger("veilix.pgp")

MAX_PUBLIC_KEY_BYTES = 64 * 1024
PROTECTED_HEADERS = ("From", "To", "Subject", "Reply-To")
OUTER_HEADERS = ("From", "To", "Subject", "Reply-To", "Date", "Message-Id", "X-Veilix-Hops", "X-Auto-Response-Suppress")
HP_OUTER_HEADERS = ("From", "To", "Subject", "Reply-To", "Date", "Message-Id")
LEGACY_DISPLAY_HEADERS = ("Subject", "From")
HIDDEN_SUBJECT = "[...]"


def _sequoia():
    import pysequoia

    return pysequoia


def _require_pack(key: Key) -> None:
    if not has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin)):
        raise HTTPException(status_code=403, detail="PACK_REQUIRED")


def _load(armored: str):
    if not armored or len(armored.encode()) > MAX_PUBLIC_KEY_BYTES:
        raise HTTPException(status_code=400, detail="INVALID_PGP_KEY")
    try:
        cert = _sequoia().Cert.from_bytes(armored.strip().encode())
    except Exception:
        raise HTTPException(status_code=400, detail="INVALID_PGP_KEY")
    if cert.has_secret_keys:
        raise HTTPException(status_code=400, detail="PGP_SECRET_KEY_REJECTED")
    try:
        revoked, expiration = cert.is_revoked, cert.expiration
    except Exception:
        raise HTTPException(status_code=400, detail="PGP_KEY_CANNOT_ENCRYPT")
    if revoked:
        raise HTTPException(status_code=400, detail="PGP_KEY_REVOKED")
    if expiration is not None and expiration <= datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="PGP_KEY_EXPIRED")
    try:
        _sequoia().encrypt(b"veilix", recipients=[cert])
        usable = _valid_encryption_key(list(_sequoia().packet.PacketPile.from_bytes(armored.strip().encode())))
    except Exception:
        raise HTTPException(status_code=400, detail="PGP_KEY_CANNOT_ENCRYPT")
    if not usable:
        raise HTTPException(status_code=400, detail="PGP_KEY_CANNOT_ENCRYPT")
    return cert


def _encrypts(flags) -> bool:
    return flags is not None and (flags.transport_encryption or flags.storage_encryption)


def _encryption_keys(packets: list) -> list[dict]:
    packet = _sequoia().packet
    keys = []
    for item in packets:
        if item.tag in (packet.Tag.PublicKey, packet.Tag.PublicSubkey):
            keys.append({"primary": item.tag == packet.Tag.PublicKey, "created": item.key_created, "signed": None, "flags": None, "validity": None, "revoked": False})
            continue
        if item.tag != packet.Tag.Signature or not keys:
            continue
        current = keys[-1]
        kind = item.signature_type
        if kind in (packet.SignatureType.SubkeyRevocation, packet.SignatureType.KeyRevocation):
            current["revoked"] = True
            continue
        binding = kind == packet.SignatureType.SubkeyBinding if not current["primary"] else kind in (
            packet.SignatureType.DirectKey,
            packet.SignatureType.PositiveCertification,
            packet.SignatureType.GenericCertification,
            packet.SignatureType.CasualCertification,
            packet.SignatureType.PersonaCertification,
        )
        if not binding or item.key_flags is None:
            continue
        created = item.signature_created
        if current["signed"] is None or (created is not None and created >= current["signed"]):
            current["signed"], current["flags"], current["validity"] = created, item.key_flags, item.key_validity_period
    return [key for key in keys if _encrypts(key["flags"]) and not key["revoked"]]


def _end(key: dict) -> datetime | None:
    return None if key["validity"] is None else key["created"] + key["validity"]


def _valid_encryption_key(packets: list) -> bool:
    now = datetime.now(timezone.utc)
    ends = [_end(key) for key in _encryption_keys(packets)]
    return any(end is None or end > now for end in ends)


def expiration(cert) -> datetime | None:
    try:
        ends = [_end(key) for key in _encryption_keys(list(_sequoia().packet.PacketPile.from_bytes(bytes(cert))))]
    except Exception as exc:
        logger.error("Lecture des sous-clés PGP impossible : %s", type(exc).__name__)
        ends = []
    last = None if not ends or None in ends else max(ends)
    known = [end for end in (cert.expiration, last) if end is not None]
    return min(known, default=None)


def _stored_public_key(key: Key) -> str:
    return unseal(object_session(key), key.id, key.pgp_public_key, context=PGP_PUBLIC_KEY)


def describe(key: Key) -> dict:
    if not key.pgp_public_key:
        return {"configured": False, "enabled": False, "protect_headers": bool(key.pgp_protect_headers), "fingerprint": None, "user_ids": [], "expires_at": None}
    fingerprint, user_ids, expires_at = None, [], None
    try:
        fingerprint = unseal(object_session(key), key.id, key.pgp_fingerprint, context=PGP_FINGERPRINT)
        cert = _sequoia().Cert.from_bytes(_stored_public_key(key).encode())
        user_ids = [str(uid.value) if hasattr(uid, "value") else str(uid) for uid in cert.user_ids]
        expires_at = expiration(cert)
    except Exception as exc:
        logger.error("Lecture de la clé PGP impossible : %s", type(exc).__name__)
    return {
        "configured": True,
        "enabled": bool(key.pgp_enabled),
        "protect_headers": bool(key.pgp_protect_headers),
        "fingerprint": fingerprint,
        "user_ids": user_ids,
        "expires_at": expires_at,
    }


def set_public_key(db: Session, key: Key, armored: str) -> Key:
    _require_pack(key)
    cert = _load(armored)
    key = lock_account(db, key.id)
    key.pgp_public_key = seal(db, key.id, armored.strip(), PGP_PUBLIC_KEY)[0]
    key.pgp_fingerprint = seal(db, key.id, str(cert.fingerprint).lower(), PGP_FINGERPRINT)[0]
    key.pgp_enabled = True
    db.commit()
    db.refresh(key)
    return key


def set_options(db: Session, key: Key, enabled: bool | None = None, protect_headers: bool | None = None) -> Key:
    key = lock_account(db, key.id)
    _require_pack(key)
    if enabled and not key.pgp_public_key:
        raise HTTPException(status_code=409, detail="PGP_KEY_MISSING")
    if enabled is not None:
        key.pgp_enabled = enabled
    if protect_headers is not None:
        key.pgp_protect_headers = protect_headers
    db.commit()
    db.refresh(key)
    return key


def remove_public_key(db: Session, key: Key) -> Key:
    key = lock_account(db, key.id)
    key.pgp_public_key = None
    key.pgp_fingerprint = None
    key.pgp_enabled = False
    db.commit()
    db.refresh(key)
    return key


def paused_by_plan(key: Key | None) -> bool:
    if not key or not key.pgp_enabled or not key.pgp_public_key:
        return False
    return not has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin))


def active_cert(key: Key | None):
    if not key or not key.pgp_enabled or not key.pgp_public_key:
        return None
    if not has_pack_features(get_effective_plan(key.key_id, key.plan, key.is_admin)):
        return None
    armored = _stored_public_key(key)
    try:
        return _sequoia().Cert.from_bytes(armored.encode())
    except Exception:
        logger.error("Clé PGP enregistrée illisible : transfert en clair refusé.")
        raise


def _legacy_display(headers: dict) -> list[str]:
    return [f"{name}: {headers[name]}" for name in LEGACY_DISPLAY_HEADERS if headers.get(name)]


def _with_legacy_html(html: str, lines: list[str]) -> str:
    element = f'<div class="header-protection-legacy-display"><pre>{html_lib.escape(chr(10).join(lines))}</pre></div>'
    end = mime_service.body_open_end(html)
    if end is None:
        return element + html
    return html[:end] + element + html[end:]


def _body(text: str, html: str, legacy: list[str]) -> EmailMessage:
    if legacy:
        text = "\n".join(legacy) + "\n\n" + (text or "")
        if html:
            html = _with_legacy_html(html, legacy)
    body = EmailMessage(policy=SMTP)
    mime_service.set_text(body.set_content, text or "")
    if html:
        mime_service.set_text(body.add_alternative, html, "html")
    if legacy:
        for part in body.walk():
            if part.get_content_type() in ("text/plain", "text/html"):
                part.set_param("hp-legacy-display", "1")
    return body


def _inner(text: str, html: str, files: list, headers: dict, outer: dict, protect: bool) -> bytes:
    body = _body(text, html, _legacy_display(headers) if protect else [])
    if files:
        mixed = EmailMessage(policy=SMTP)
        mixed.make_mixed()
        mixed.attach(body)
        for _, (name, content, content_type) in files:
            maintype, _, subtype = (content_type or "application/octet-stream").partition("/")
            mixed.add_attachment(content, maintype=maintype or "application", subtype=subtype or "octet-stream", filename=name)
        body = mixed
    for name in PROTECTED_HEADERS:
        if headers.get(name):
            body[name] = headers[name]
    for name in HP_OUTER_HEADERS:
        if outer.get(name):
            body["HP-Outer"] = f"{name}: {outer[name]}"
    body.set_param("hp", "cipher")
    body.set_param("protected-headers", "v1")
    return body.as_bytes()


def encrypted_mime(data: dict, files: list, cert, protect_headers: bool = True) -> bytes:
    with mime_service.one_at_a_time(sum(map(len, (data.get("text") or "", data.get("html") or "", *(item[1] for _, item in files))))):
        return _encrypted_mime(data, files, cert, protect_headers)


PLACE = "VEILIX-ENCRYPTED-CONTENT"


def _encrypted_mime(data: dict, files: list, cert, protect_headers: bool) -> bytes:
    values = {
        "From": data.get("from"),
        "To": data.get("to"),
        "Subject": data.get("subject"),
        "Reply-To": data.get("h:Reply-To"),
        "Date": data.get("_date") or formatdate(localtime=False),
        "Message-Id": data.get("h:Message-Id") or make_msgid(domain=mime_service.message_id_domain(data.get("from"))),
        "X-Veilix-Hops": data.get("h:X-Veilix-Hops"),
        "X-Auto-Response-Suppress": data.get("h:X-Auto-Response-Suppress"),
    }
    outer_values = dict(values)
    if protect_headers:
        outer_values["From"] = parseaddr(values["From"] or "")[1]
        outer_values["Subject"] = HIDDEN_SUBJECT
    inner = _inner(data.get("text", ""), data.get("html", ""), files, values, outer_values, protect_headers)
    payload = _sequoia().encrypt(inner, recipients=[cert])
    del inner
    outer = MIMEMultipart("encrypted", policy=SMTP, protocol="application/pgp-encrypted")
    control = MIMEBase("application", "pgp-encrypted", policy=SMTP)
    del control["MIME-Version"]
    control.set_payload("Version: 1\n")
    control.add_header("Content-Description", "PGP/MIME version identification")
    outer.attach(control)
    encrypted = MIMEBase("application", "octet-stream", policy=SMTP, name="encrypted.asc")
    del encrypted["MIME-Version"]
    encrypted.set_payload(PLACE)
    encrypted.add_header("Content-Transfer-Encoding", "7bit")
    encrypted.add_header("Content-Description", "OpenPGP encrypted message")
    encrypted.add_header("Content-Disposition", "inline", filename="encrypted.asc")
    outer.attach(encrypted)
    for name in OUTER_HEADERS:
        if outer_values.get(name):
            outer[name] = outer_values[name]
    before, _, after = outer.as_bytes().rpartition(PLACE.encode("ascii"))
    return b"".join((before, payload.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n"), after))
