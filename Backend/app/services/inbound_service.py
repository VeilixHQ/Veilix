import hashlib
import hmac
import html as html_lib
import logging
import re
from datetime import datetime, timedelta, timezone
from dataclasses import dataclass, field
from email.utils import format_datetime, formataddr, make_msgid, parseaddr, parsedate_to_datetime

from sqlalchemy import or_
from sqlalchemy.orm import Session, object_session

from app.core import config, dedupe, dmarc, rate_limit
from app.core.config import INTERNAL_DOMAINS
from app.core.envelope import ALIAS_DESTINATION, unseal
from app.models.alias import Alias
from app.models.key import Key
from app.services import action_service, alias_service, domain_service, email_service, leak_service, mime_service, pgp_service, privacy, reply_service, sender_auth, sender_block_service
from app.services.destination_service import is_verified

logger = logging.getLogger("veilix.inbound")

MAX_ATTACHMENTS = 10
UNSUBSCRIBE_URI = re.compile(r"<(https://[!#-;=?-~]{1,1000})>")
UNSUBSCRIBE_MAX = 2000
MAX_ATTACHMENTS_BYTES = 14 * 1024 * 1024
MAX_ALTERNATIVE_LETTERS = 1024 * 1024
MAX_RECEIVED_HEADERS = 30
HOUR_SECONDS = 3600
DAY_SECONDS = 24 * 3600
PGP_PAUSED_NOTICE_DAYS = 7
PGP_EXPIRY_NOTICE_DAYS = 14
OVERSIZE_NOTICE = "[Veilix] Pièces jointes non transférées (taille supérieure à 14 Mo)."
TOO_MANY_NOTICE = "[Veilix] {count} pièce(s) jointe(s) non transférée(s) : un message transféré en contient au plus {limit} / {count} attachment(s) not forwarded: a forwarded message holds at most {limit}."
DATE_FUTURE_SLACK = timedelta(days=1)
CUT_NOTICE = "[Veilix] Message trop long : la fin n'a pas été transmise / Message too long: the end was not forwarded."
REFUSED_NOTICE = "[Veilix] Pièces jointes non transférées (refusées par le service d'envoi)."
EMPTY_BODY_NOTICE = "[Veilix] Ce message ne contient pas de texte."
ATTACHMENT_ONLY_NOTICE = "[Veilix] Ce message ne contient pas de texte : son contenu se trouve en pièce jointe."
NO_REPLY_NOTICE = "[Veilix] Expéditeur non authentifié : la réponse via l'alias est désactivée pour ce message."
REMOVED_ATTACHMENT_NOTICE = "[Veilix] Une ou plusieurs pièces jointes n'ont pas été transmises."
BLOCKED_FORMAT_NOTICE = "[Veilix] Pièce jointe non transmise, son format est bloqué par les messageries pour raison de sécurité / Attachment not forwarded, its format is blocked by mail providers for security reasons\u00a0: {names}"
BLOCKED_EXTENSIONS = frozenset((
    "ade", "adp", "apk", "app", "appx", "appxbundle", "asp", "bas", "bat", "cab", "cer", "chm", "cmd", "com", "cpl", "crt",
    "csh", "der", "diagcab", "diagcfg", "diagpack", "dll", "dmg", "ex_", "exe", "fxp", "gadget", "hlp", "hta", "img", "inf",
    "ins", "iso", "isp", "its", "jar", "jnlp", "js", "jse", "ksh", "lib", "lnk", "mad", "maf", "mag", "mam", "maq", "mar",
    "mas", "mat", "mau", "mav", "maw", "mda", "mdb", "mde", "mdt", "mdw", "mdz", "mjs", "msc", "msh", "msh1", "msh2",
    "mshxml", "msh1xml", "msh2xml", "msi", "msix", "msixbundle", "msp", "mst", "nsh", "ops", "pcd", "pif", "plg", "prf",
    "prg", "ps1", "ps1xml", "ps2", "ps2xml", "psc1", "psc2", "reg", "scf", "scr", "sct", "shb", "shs", "sys", "tmp", "url",
    "vb", "vbe", "vbs", "vhd", "vps", "vsmacros", "vss", "vst", "vsw", "vxd", "ws", "wsc", "wsf", "wsh", "xll", "xnk",
))
MAX_DISPLAY_NAME = 40
SPAM_TAG = "[Spam ?] "
SUSPECT_TAG = "[Expéditeur non vérifié] "
NO_SUBJECT = "(sans objet)"
DELIVERED_STATUSES = ("forwarded", "replied")
IGNORED = {"status": "ignored"}
BLOCKED = {"status": "blocked"}
UNAUTHENTICATED_ORIGIN = "non-authentifie"
SHARED_PROVIDER_FACTOR = 5
SHARED_PROVIDERS = frozenset((
    "gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com",
    "yahoo.com", "yahoo.fr", "ymail.com", "aol.com", "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me",
    "fastmail.com", "gmx.com", "gmx.fr", "gmx.de", "gmx.net", "web.de", "orange.fr", "wanadoo.fr", "free.fr", "laposte.net",
    "sfr.fr", "neuf.fr", "bbox.fr", "yandex.com", "yandex.ru", "mail.ru", "zoho.com", "tutanota.com", "tuta.io", "mailo.com",
))
UNREADABLE_SENDER = "Expéditeur illisible"
MISSING_VERDICT_HINT = ", vérifier STALWART_AUTHSERV_ID et l'en-tête Authentication-Results ajouté par Stalwart"

ROLE_LOCAL_PARTS = frozenset(("postmaster", "abuse"))
DAILY_VOLUME_SCOPES = ("fwd-alias-day", "fwd-key-day")
FIRST_PER_HOUR = 2
FIRST_PER_DAY = 5
WAITING_LARGE_BYTES = 256 * 1024
WAITING_LARGE_PER_DAY = 5
WAITING_SMALL_PER_DAY = 200
WAITING_SENDERS_PER_OWNER = 5


class Deferred(Exception):
    pass


class LimitReached(Deferred):
    def __init__(self, scope: str):
        super().__init__(scope)
        self.scope = scope


class Throttled(Deferred):
    pass


class Rejected(Exception):
    pass


class ReplyTooLarge(Rejected):
    def __init__(self, origin: str, recipient: str) -> None:
        super().__init__()
        self.origin = origin
        self.recipient = recipient


@dataclass
class InboundMessage:
    recipient: str
    from_header: str
    envelope_sender: str
    subject: str
    text: str
    html: str
    attachments: list[tuple[str, bytes, str]] = field(default_factory=list)
    headers: list[tuple[str, str]] = field(default_factory=list)
    dedupe_key: str | None = None
    dmarc_domain: str | None = None
    dmarc_failed: bool = False
    trusted_verdicts: bool = False
    from_address: str | None = None
    encrypted: tuple[str, str | None, str] | None = None
    cut: bool = False


def normalize_address(value: str) -> str:
    return parseaddr(value or "")[1].strip().lower()


def clean(value: str) -> str:
    return " ".join("".join(ch for ch in (value or "") if ch.isprintable() or ch.isspace()).split())


def is_internal(address: str) -> bool:
    return address.rpartition("@")[2] in INTERNAL_DOMAINS


def is_role_address(recipient: str) -> bool:
    address = normalize_address(recipient)
    return is_internal(address) and address.rpartition("@")[0] in ROLE_LOCAL_PARTS


def sender_of(message: InboundMessage) -> str:
    if message.from_address is not None:
        return message.from_address
    return normalize_address(message.from_header) or normalize_address(message.envelope_sender)


def _auth_from(message: InboundMessage) -> str:
    return message.from_address if message.from_address is not None else message.from_header


def _unreadable_from(message: InboundMessage) -> bool:
    return message.from_address == ""


def same_mailbox(first: str, second: str) -> bool:
    if not first or not second:
        return False
    if first == second:
        return True
    first_local, _, first_domain = first.rpartition("@")
    second_local, _, second_domain = second.rpartition("@")
    domain = sender_auth.comparable_domain(first_domain)
    return bool(first_local) and first_local == second_local and bool(domain) and domain == sender_auth.comparable_domain(second_domain)


def without_at_sign(value: str) -> str:
    return " ".join(value.replace("@", " at ").split())


def display_name(from_header: str, sender: str) -> str:
    if not sender:
        return UNREADABLE_SENDER
    name = clean(parseaddr(from_header or "")[0])
    if not name or name.lower() == sender:
        return without_at_sign(sender)
    if len(name) > MAX_DISPLAY_NAME:
        name = name[:MAX_DISPLAY_NAME - 1].rstrip() + "…"
    return without_at_sign(f"{name} ({sender})")


def destination_of(alias: Alias) -> str:
    return unseal(object_session(alias), alias.key_id, alias.destination_email, alias.key_version, context=ALIAS_DESTINATION).strip().lower()


def _deliverable(db: Session, alias: Alias | None) -> str | None:
    if not alias or alias.status != "active":
        return None
    key = db.get(Key, alias.key_id)
    if not key or key.status != "active":
        return None
    if alias.domain_id and not (domain_service.pack_active(key) and domain_service.is_verified_domain(db, alias.domain_id)):
        return None
    if not is_verified(db, alias.key_id, alias.email_hmac):
        return None
    destination = destination_of(alias)
    if not destination or is_internal(destination):
        return None
    return destination


def _html_notice(html: str, fragment: str) -> str:
    end = mime_service.body_open_end(html)
    if end is not None:
        return f"{html[:end]}{fragment}{html[end:]}"
    return f"{fragment}{html}"


def _with_notice(data: dict, notice: str) -> None:
    data["text"] = f"{data.get('text', '')}\n\n{notice}".strip()
    if data.get("html"):
        data["html"] = _html_notice(data["html"], f"<p>{notice}</p>")


def _oversized(attachments: list[tuple[str, bytes, str]]) -> bool:
    return sum(len(content) for _, content, _ in attachments[:MAX_ATTACHMENTS]) > MAX_ATTACHMENTS_BYTES


def _blocked_format(name: str) -> bool:
    base, dot, extension = (name or "").rstrip(" .").rpartition(".")
    return bool(dot and base) and extension.lower() in BLOCKED_EXTENSIONS


def _with_blocked_notice(data: dict, names: list[str]) -> None:
    notice = BLOCKED_FORMAT_NOTICE.format(names=", ".join(names))
    data["text"] = f"{data.get('text', '')}\n\n{notice}".strip()
    if data.get("html"):
        data["html"] = _html_notice(data["html"], f"<p>{html_lib.escape(notice)}</p>")


def _inline(item: tuple, html: str) -> bool:
    content_id = getattr(item, "content_id", None)
    return bool(content_id) and item[2].lower().startswith("image/") and f"cid:{content_id.lower()}" in html


def original_date(headers: list[tuple[str, str]]) -> str | None:
    value = next((value for key, value in headers if key.strip().lower() == "date"), None)
    if not value:
        return None
    try:
        moment = parsedate_to_datetime(value.strip())
    except (TypeError, ValueError, IndexError, OverflowError):
        return None
    if moment is None:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    if moment > datetime.now(timezone.utc) + DATE_FUTURE_SLACK:
        return None
    return format_datetime(moment)


def _content(text: str, html: str, attachments: list[tuple[str, bytes, str]], data: dict, oversized: bool = False, dropped: int = 0, cut: bool = False) -> list:
    kept = attachments[:MAX_ATTACHMENTS]
    blocked = [item[0] for item in kept if _blocked_format(item[0])]
    kept = [item for item in kept if not _blocked_format(item[0])]
    referenced = (html or "").lower()
    files = [("inline" if _inline(item, referenced) else "attachment", item) for item in kept]
    data["text"] = text or ""
    if html:
        data["html"] = html
        if not data["text"].strip():
            data["text"] = privacy.shortened(privacy.html_to_text(html), MAX_ALTERNATIVE_LETTERS)
    if cut:
        _with_notice(data, CUT_NOTICE)
    if dropped:
        _with_notice(data, TOO_MANY_NOTICE.format(count=dropped, limit=MAX_ATTACHMENTS))
    if blocked:
        _with_blocked_notice(data, blocked)
    if oversized or _oversized(kept):
        files = []
        _with_notice(data, OVERSIZE_NOTICE)
    if not data["text"].strip() and not (html or "").strip():
        data["text"] = ATTACHMENT_ONLY_NOTICE if files else EMPTY_BODY_NOTICE
    return files


def _thread(data: dict, known: list[str]) -> None:
    if not known:
        return
    data["h:In-Reply-To"] = known[-1]
    data["h:References"] = " ".join(known)


def _outbound_id(dedupe_key: str | None, kind: str) -> str | None:
    if not dedupe_key or not config.HMAC_SECRET:
        return None
    digest = hmac.new(config.HMAC_SECRET.encode(), f"outbound:{kind}:{dedupe_key}".encode(), hashlib.sha256).hexdigest()
    return f"<{digest[:40]}@{config.SENDING_DOMAIN or config.DOMAIN}>"


def _send(data: dict, files: list, signer=None) -> int:
    try:
        email_service.send_message(data, files, signer)
        return len(files)
    except email_service.SendRejected:
        if not files:
            raise Rejected()
    degraded = dict(data)
    degraded.pop("_encrypted", None)
    _with_notice(degraded, REFUSED_NOTICE)
    try:
        email_service.send_message(degraded, [], signer)
    except email_service.SendRejected:
        raise Rejected()
    return 0


def _throttle(limits: tuple[tuple[str, str, int, int], ...]) -> None:
    for scope, identifier, limit, window in limits:
        if not rate_limit.allow(scope, identifier, limit, window):
            raise Deferred()


def _reserve(limits: tuple[tuple[str, str, int, int], ...]) -> list:
    reservations = []
    for scope, identifier, limit, window in limits:
        reservation = rate_limit.reserve(scope, identifier, limit, window)
        if reservation is None:
            rate_limit.release(reservations)
            raise LimitReached(scope)
        reservations.append(reservation)
    return reservations


def _reserve_forward(own: tuple[tuple[str, str, int, int], ...], shared: list[tuple[tuple, tuple]]) -> list:
    reservations = _reserve(own)
    for first, burst in shared:
        try:
            reservations += _reserve(first)
            continue
        except LimitReached:
            pass
        try:
            reservations += _reserve(burst)
        except LimitReached:
            rate_limit.release(reservations)
            raise LimitReached(burst[-1][0]) from None
    return reservations


def _sender_origin(sender: str, authenticated: bool) -> str:
    if not authenticated:
        return UNAUTHENTICATED_ORIGIN
    return leak_service.registrable_domain(sender) or sender.rpartition("@")[2]


def _sender_identity(sender: str) -> str:
    local, _, domain = sender.lower().rpartition("@")
    return f"{local.split('+', 1)[0].replace('.', '')}@{domain}"


def _forward_limits(alias: Alias, sender: str, authenticated: bool) -> tuple[tuple[str, str, int, int], ...]:
    origin = _sender_origin(sender, authenticated)
    if authenticated and origin in SHARED_PROVIDERS:
        identity = _sender_identity(sender)
        return (
            ("fwd-sender-hour", f"{alias.id}:{identity}", config.FORWARD_LIMIT_PER_SENDER_HOUR, HOUR_SECONDS),
            ("fwd-provider-hour", f"{alias.id}:{origin}", config.FORWARD_LIMIT_PER_SENDER_HOUR * SHARED_PROVIDER_FACTOR, HOUR_SECONDS),
            ("fwd-sender-day", f"{alias.key_id}:{identity}", config.FORWARD_LIMIT_PER_SENDER_DAY, DAY_SECONDS),
            ("fwd-provider-day", f"{alias.key_id}:{origin}", config.FORWARD_LIMIT_PER_SENDER_DAY * SHARED_PROVIDER_FACTOR, DAY_SECONDS),
        )
    return (
        ("fwd-sender-hour", f"{alias.id}:{origin}", config.FORWARD_LIMIT_PER_SENDER_HOUR, HOUR_SECONDS),
        ("fwd-sender-day", f"{alias.key_id}:{origin}", config.FORWARD_LIMIT_PER_SENDER_DAY, DAY_SECONDS),
    )


def _sender_bucket(sender: str, authenticated: bool) -> tuple[str, str | None]:
    origin = _sender_origin(sender, authenticated)
    if authenticated and origin in SHARED_PROVIDERS:
        return _sender_identity(sender), origin
    return origin, None


def _shared_limits(alias: Alias, sender: str, authenticated: bool) -> list[tuple[tuple, tuple]]:
    bucket, provider = _sender_bucket(sender, authenticated)
    choices = []
    for name, owner, limit, window, first in (
        ("alias-hour", alias.id, config.FORWARD_LIMIT_PER_ALIAS_HOUR, HOUR_SECONDS, FIRST_PER_HOUR),
        ("alias-day", alias.id, config.FORWARD_LIMIT_PER_ALIAS_DAY, DAY_SECONDS, FIRST_PER_DAY),
        ("key-day", alias.key_id, config.FORWARD_LIMIT_PER_KEY_DAY, DAY_SECONDS, FIRST_PER_DAY),
    ):
        pool = max(1, limit // 3)
        everyone = (f"fwd-{name}", str(owner), limit, window)
        by_provider = ((f"fwd-new-prov-{name}", f"{owner}:{provider}", max(1, pool // 2), window),) if provider else ()
        protected = (
            (f"fwd-new-from-{name}", f"{owner}:{bucket}", min(first, pool), window),
            *by_provider,
            (f"fwd-first-{name}", str(owner), pool, window),
            everyone,
        )
        choices.append((protected, ((f"fwd-burst-{name}", str(owner), max(1, limit - pool), window), everyone)))
    return choices


def _may_wait(owner: int, bucket: str, message: InboundMessage) -> bool:
    identity = f"{owner}:{_content_digest(message)}"
    if rate_limit.count("fwd-waiting-msg", identity, DAY_SECONDS):
        return True
    size = len(message.text) + len(message.html) + sum(len(content) for _, content, _ in message.attachments)
    kind, limit = ("large", WAITING_LARGE_PER_DAY) if size > WAITING_LARGE_BYTES else ("small", WAITING_SMALL_PER_DAY)
    try:
        _reserve((
            (f"fwd-waiting-{kind}", f"{owner}:{bucket}", limit, DAY_SECONDS),
            (f"fwd-waiting-{kind}-all", str(owner), limit * WAITING_SENDERS_PER_OWNER, DAY_SECONDS),
        ))
    except LimitReached:
        return False
    rate_limit.record("fwd-waiting-msg", identity, DAY_SECONDS)
    return True


def _content_digest(message: InboundMessage) -> str:
    digest = hashlib.sha256()
    for part in (message.recipient, message.subject, message.text, message.html, repr(message.headers), *(item for name, content, _ in message.attachments for item in (name, content))):
        value = part if isinstance(part, bytes) else str(part).encode("utf-8", "surrogatepass")
        digest.update(len(value).to_bytes(8, "big"))
        digest.update(value)
    return digest.hexdigest()


def _warn_volume(alias: Alias, destination: str) -> None:
    if not rate_limit.allow("forward-limit-notice", str(alias.key_id), 1, DAY_SECONDS):
        return
    try:
        email_service.send_forward_limit_reached(destination, alias.alias_email, f"{config.FRONTEND_URL}/dashboard")
    except Exception as exc:
        logger.error("Envoi de l'avis de volume inhabituel impossible : %s", type(exc).__name__)


def _drop_untrusted_verdicts(message: InboundMessage) -> None:
    if not message.trusted_verdicts:
        message.headers = sender_auth.without_verdicts(message.headers)


def sender_verified(message: InboundMessage) -> bool:
    _drop_untrusted_verdicts(message)
    return sender_auth.sender_authenticated(message.headers, _auth_from(message), message.envelope_sender, message.dmarc_domain, message.dmarc_failed)


def process(db: Session, message: InboundMessage) -> dict:
    recipient = normalize_address(message.recipient)
    sender = sender_of(message)
    if not recipient or not (sender or _unreadable_from(message)):
        return dict(IGNORED)
    _drop_untrusted_verdicts(message)
    token = reply_service.reply_token(recipient)
    if token is not None:
        return _reply(db, token, sender, message)
    return _forward(db, recipient, sender, message)


def process_once(db: Session, message: InboundMessage) -> dict:
    key = message.dedupe_key
    if key:
        state = dedupe.claim_message(key, message.recipient)
        if state == dedupe.DONE:
            return {"status": "duplicate"}
        if state == dedupe.BUSY:
            raise Deferred()
    try:
        result = process(db, message)
    except (Rejected, privacy.BodyTooLarge) as refused:
        if key:
            dedupe.complete_message(key, "rejected")
        raise (refused if isinstance(refused, Rejected) else Rejected()) from None
    except BaseException:
        if key:
            dedupe.release_message(key)
        raise
    if key:
        if result["status"] in DELIVERED_STATUSES:
            dedupe.complete_message(key, result["status"])
        else:
            dedupe.release_message(key)
    return result


def _notice_due(db: Session, key: Key, column, days: int) -> bool:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    claimed = db.query(Key).filter(Key.id == key.id, or_(column.is_(None), column <= now - timedelta(days=days))).update({column: now}, synchronize_session=False)
    db.commit()
    return bool(claimed)


def _warn_pgp_expiry(db: Session, key: Key, cert, destination: str) -> None:
    expiration = pgp_service.expiration(cert)
    if expiration is None or expiration > datetime.now(timezone.utc) + timedelta(days=PGP_EXPIRY_NOTICE_DAYS):
        return
    if not _notice_due(db, key, Key.pgp_expiry_notified_at, PGP_EXPIRY_NOTICE_DAYS):
        return
    try:
        email_service.send_pgp_expiry(destination, expiration, f"{config.FRONTEND_URL}/settings")
    except Exception as exc:
        logger.error("Envoi de l'avis d'expiration de la clé PGP impossible : %s", type(exc).__name__)


def catch_all_domain(db: Session, recipient: str):
    local, _, domain_name = recipient.partition("@")
    if not local or not domain_name or is_internal(recipient):
        return None
    domain = domain_service.find_verified(db, domain_name)
    if domain is None or not domain.catch_all or alias_service.was_deleted(db, domain.id, recipient):
        return None
    owner = db.get(Key, domain.key_id)
    if owner is None or not domain_service.pack_active(owner):
        return None
    created = db.query(Alias.id).filter(Alias.key_id == owner.id, Alias.from_catch_all.is_(True)).count()
    if created >= config.CATCH_ALL_MAX_ALIASES_PER_KEY:
        return None
    return domain


def _catch_all(db: Session, domain, recipient: str, sender: str) -> Alias | None:
    alias = alias_service.create_catch_all_alias(db, domain, recipient, _sender_origin(sender, True))
    if alias is not None:
        logger.info("Alias créé à la volée par le catch-all d'un domaine personnalisé.")
    return alias


def _blockable_senders(message: InboundMessage, sender: str) -> list[str]:
    senders = [sender, normalize_address(message.envelope_sender)]
    if not sender or _unreadable_from(message):
        senders.append(normalize_address(message.from_header))
    return list(dict.fromkeys(value for value in senders if value))


def _admit(db: Session, alias: Alias, sender: str, message: InboundMessage) -> tuple[str | None, dict | None]:
    destination = _deliverable(db, alias)
    if not destination:
        if alias.status == "disabled":
            sender_block_service.count_blocked(db, alias.id)
        return None, dict(IGNORED)
    block = next((found for value in _blockable_senders(message, sender) if (found := sender_block_service.matching_block(db, alias.id, value)) is not None), None)
    if block is not None:
        sender_block_service.count_blocked(db, alias.id, block.id)
        logger.info("Message refusé : expéditeur bloqué par le titulaire de l'alias.")
        return None, dict(BLOCKED)
    return destination, None


def _count_blocked(db: Session, alias: Alias | None) -> None:
    if alias is not None:
        sender_block_service.count_blocked(db, alias.id)


def _accepts_suspected_spam(db: Session, alias: Alias) -> bool:
    owner = db.get(Key, alias.key_id)
    return bool(owner and owner.receive_suspected_spam)


def _screen(db: Session, alias: Alias | None, message: InboundMessage) -> tuple[str | None, bool]:
    headers = message.headers
    if sender_auth.hops(headers) >= config.MAX_FORWARD_HOPS or sender_auth.received_count(headers) > MAX_RECEIVED_HEADERS:
        logger.warning("Message refusé : boucle de transfert détectée.")
        return None, True
    flagged, score = sender_auth.spam_verdict(headers)
    if flagged and score is not None and score >= config.SPAM_DROP_SCORE:
        logger.warning("Message refusé : classé indésirable par le filtre entrant.")
        _count_blocked(db, alias)
        return None, True
    if flagged and alias is not None and not _accepts_suspected_spam(db, alias):
        logger.info("Message refusé : probablement indésirable, réception non demandée par le titulaire.")
        _count_blocked(db, alias)
        return None, True
    policy_of = dmarc.policy if config.DMARC_ENFORCEMENT else None
    trust = sender_auth.forward_trust(headers, _auth_from(message), message.envelope_sender, policy_of, message.dmarc_domain, message.dmarc_failed)
    if trust == sender_auth.REJECTED:
        logger.warning("Message refusé : expéditeur usurpé (échec SPF, DKIM ou DMARC).")
        _count_blocked(db, alias)
        return None, True
    if trust == sender_auth.UNKNOWN:
        logger.error("Verdict SPF/DKIM absent : message transféré comme non vérifié%s.", MISSING_VERDICT_HINT)
    return trust, flagged


def _forward(db: Session, recipient: str, sender: str, message: InboundMessage) -> dict:
    alias = db.query(Alias).filter(Alias.alias_email == recipient).first()
    catch_all_target = None
    destination = None
    if alias is None:
        catch_all_target = catch_all_domain(db, recipient)
        if catch_all_target is None:
            return dict(IGNORED)
    else:
        destination, refusal = _admit(db, alias, sender, message)
        if refusal is not None:
            return refusal
    trust, flagged = _screen(db, alias, message)
    if trust is None:
        return dict(IGNORED)
    if alias is None:
        if flagged or trust != sender_auth.AUTHENTICATED:
            logger.info("Catch-all : aucun alias créé pour un message indésirable ou un expéditeur non authentifié.")
            return dict(IGNORED)
        alias = _catch_all(db, catch_all_target, recipient, sender)
        if alias is None:
            return dict(IGNORED)
        destination, refusal = _admit(db, alias, sender, message)
        if refusal is not None:
            return refusal
    authenticated = trust == sender_auth.AUTHENTICATED
    try:
        reservations = _reserve_forward(_forward_limits(alias, sender, authenticated), _shared_limits(alias, sender, authenticated))
    except LimitReached as reached:
        waits = authenticated and _may_wait(alias.key_id, _sender_bucket(sender, True)[0], message)
        if reached.scope in DAILY_VOLUME_SCOPES or (authenticated and not waits):
            _warn_volume(alias, destination)
        if waits:
            raise
        raise Throttled() from None
    try:
        sent = _relay(db, alias, destination, sender, message, sender_auth.hops(message.headers), flagged, authenticated)
    except email_service.DirectLimit as reached:
        rate_limit.release(reservations)
        if not reached.own or _may_wait(alias.key_id, _sender_bucket(sender, authenticated)[0], message):
            raise
        _warn_volume(alias, destination)
        raise Throttled() from None
    except BaseException:
        rate_limit.release(reservations)
        raise
    sender_block_service.count_forwarded(db, alias.id)
    logger.info("Message transféré (%d pièce(s) jointe(s)).", sent)
    return {"status": "forwarded"}


def _header_values(headers: list[tuple[str, str]], name: str) -> list[str]:
    return [value for key, value in headers if key.strip().lower() == name]


def list_unsubscribe(headers: list[tuple[str, str]]) -> tuple[str | None, bool]:
    values = _header_values(headers, "list-unsubscribe")
    if len(values) != 1:
        return None, False
    uris = UNSUBSCRIBE_URI.findall(" ".join(values[0].split()))
    if not uris:
        return None, False
    value = ", ".join(f"<{uri}>" for uri in dict.fromkeys(uris))
    if len(value) > UNSUBSCRIBE_MAX:
        return None, False
    posts = _header_values(headers, "list-unsubscribe-post")
    one_click = len(posts) == 1 and " ".join(posts[0].split()).lower() == "list-unsubscribe=one-click"
    return value, one_click


def _relay(db: Session, alias: Alias, destination: str, sender: str, message: InboundMessage, hops: int, flagged: bool, authenticated: bool) -> int:
    leaked_from = leak_service.observe(db, alias, sender) if authenticated else None
    owner_key = db.get(Key, alias.key_id)
    leak_alert = leaked_from is not None and leak_service.alerts_enabled(owner_key)

    subject = clean(message.subject) or NO_SUBJECT
    if leak_alert:
        subject = leak_service.SUBJECT_TAG + subject
    if flagged:
        subject = SPAM_TAG + subject
    elif not authenticated:
        subject = SUSPECT_TAG + subject
    shown = f"{display_name(message.from_header, sender)} via Veilix"
    data = {
        "from": formataddr((shown, alias.alias_email)),
        "to": destination,
        "subject": subject,
        "h:X-Veilix-Hops": str(hops + 1),
        "h:X-Auto-Response-Suppress": "OOF, AutoReply",
    }
    if authenticated and not flagged:
        unsubscribe, one_click = list_unsubscribe(message.headers)
        if unsubscribe:
            data["h:List-Unsubscribe"] = unsubscribe
            if one_click:
                data["h:List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    attachments = [
        mime_service.replaced(item, name=privacy.safe_filename(item[0], mime_service.fallback_name(index, item[2])))
        for index, item in enumerate(message.attachments[:MAX_ATTACHMENTS], start=1)
    ]
    reply_allowed = bool(sender) and (authenticated or not config.REPLY_REQUIRE_AUTHENTICATED_SENDER)
    reply_address = None
    if reply_allowed:
        reply_address = reply_service.reply_address(db, alias, sender)
        data["from"] = formataddr((shown, reply_address))
        data["origin"] = alias.alias_email
        data["h:Reply-To"] = reply_address
        attachments = [privacy.redirect_organizer(item, sender, reply_address) for item in attachments]
    attachments = [item if reply_address and f"mailto:{reply_address}".encode() in item[1] else mime_service.without_method(item) for item in attachments]
    outbound_id = _outbound_id(message.dedupe_key, "forward") or make_msgid(domain=config.SENDING_DOMAIN or config.DOMAIN)
    data["h:Message-Id"] = outbound_id
    if reply_address:
        original_id = mime_service.clean_message_id(sender_auth.message_id(message.headers))
        _thread(data, reply_service.forward_thread(db, alias, sender, original_id, outbound_id))
    date = original_date(message.headers)
    if date:
        data["_date"] = date
    with mime_service.one_at_a_time(len(message.text) + len(message.html)):
        files = _content(message.text, message.html, attachments, data, dropped=max(0, len(message.attachments) - MAX_ATTACHMENTS), cut=message.cut)
        if leak_alert:
            _with_notice(data, leak_service.NOTICE.format(domain=leaked_from))
        if not reply_allowed:
            _with_notice(data, NO_REPLY_NOTICE)
        action_service.add_footer(data, alias, reply_address)
    signer = None if reply_address else domain_service.signer_for(db, alias)
    cert = pgp_service.active_cert(owner_key)
    if cert is not None:
        _warn_pgp_expiry(db, owner_key, cert, destination)
        try:
            email_service.send_mime(destination, pgp_service.encrypted_mime(data, files, cert, owner_key.pgp_protect_headers), signer, data.get("origin") or "")
        except email_service.SendRejected:
            raise Rejected()
        return len(files)
    if pgp_service.paused_by_plan(owner_key) and _notice_due(db, owner_key, Key.pgp_paused_notified_at, PGP_PAUSED_NOTICE_DAYS):
        try:
            email_service.send_pgp_paused(destination, f"{config.FRONTEND_URL}/pricing")
        except Exception as exc:
            logger.error("Envoi de l'avis de chiffrement suspendu impossible : %s", type(exc).__name__)
    if message.encrypted and authenticated and not flagged:
        data["_encrypted"] = message.encrypted
    return _send(data, files, signer)


def _writing_owner(db: Session, alias: Alias, sender: str, message: InboundMessage) -> str | None:
    owner = _deliverable(db, alias)
    if not owner or not same_mailbox(sender, owner):
        logger.warning("Réponse refusée : expéditeur non autorisé.")
        return None
    if reply_service.replies_banned(db, owner):
        logger.warning("Réponse refusée : adresse d'un compte supprimé après une suspension pour plaintes.")
        return None
    if not sender_auth.sender_authenticated(message.headers, _auth_from(message), message.envelope_sender, message.dmarc_domain, message.dmarc_failed):
        if sender_auth.has_verdict(message.headers):
            logger.warning("Réponse refusée : expéditeur non authentifié par SPF ou DKIM.")
        else:
            logger.warning("Réponse refusée : verdict SPF/DKIM absent%s.", MISSING_VERDICT_HINT)
        return None
    if sender_auth.auto_submitted(message.headers):
        logger.info("Réponse automatique non relayée.")
        return None
    return owner


def _reply(db: Session, token: str, sender: str, message: InboundMessage) -> dict:
    found = reply_service.find_route(db, token)
    if not found:
        logger.warning("Réponse refusée : adresse de réponse inconnue.")
        return dict(IGNORED)
    alias, correspondent = found
    owner = _writing_owner(db, alias, sender, message)
    if owner is None:
        return dict(IGNORED)
    if is_internal(correspondent) and reply_service.reply_token(correspondent) is not None:
        logger.warning("Réponse refusée : correspondant interne.")
        return dict(IGNORED)
    try:
        counted = _reserve((
            ("reply-key-hour", str(alias.key_id), config.REPLY_LIMIT_PER_KEY_HOUR, HOUR_SECONDS),
            ("reply-key-day", str(alias.key_id), config.REPLY_LIMIT_PER_KEY_DAY, DAY_SECONDS),
        ))
    except LimitReached:
        if _may_wait(alias.key_id, "reply", message):
            raise Deferred() from None
        _warn_volume(alias, owner)
        raise Throttled() from None
    if message.cut:
        raise ReplyTooLarge(alias.alias_email, correspondent)

    reply_address = normalize_address(message.recipient)
    scrubber = privacy.Scrubber({owner: alias.alias_email, reply_address: correspondent}, protected=(owner,), owner=alias.key_id)
    data = {
        "from": alias.alias_email,
        "to": correspondent,
        "subject": scrubber.text(clean(message.subject)) or NO_SUBJECT,
    }
    attachments = []
    removed = []
    unverifiable = []
    signed = False
    budget = privacy.message_budget()
    oversized = _oversized(message.attachments)
    for index, item in enumerate([] if oversized else message.attachments[:MAX_ATTACHMENTS], start=1):
        try:
            cleaned, verdict = scrubber.screen(item, index, budget)
        except privacy.Busy:
            logger.info("Réponse différée : inspections de pièces jointes en cours.")
            if index == 1:
                rate_limit.release(counted)
            raise Deferred()
        if cleaned is not None:
            attachments.append(cleaned)
            continue
        if verdict == privacy.SIGNATURE:
            signed = True
            continue
        name = privacy.safe_filename(scrubber.text(item[0]), f"piece-{index}")
        (unverifiable if verdict == privacy.UNVERIFIABLE else removed).append(name)
    outbound_id = _outbound_id(message.dedupe_key, "reply") or make_msgid(domain=config.SENDING_DOMAIN or config.DOMAIN)
    data["h:Message-Id"] = outbound_id
    owner_id = mime_service.clean_message_id(sender_auth.message_id(message.headers))
    _thread(data, reply_service.reply_thread(db, alias, token, owner_id, outbound_id))
    dropped = 0 if oversized else max(0, len(message.attachments) - MAX_ATTACHMENTS)
    try:
        text, signed_text = privacy.without_signatures(action_service.strip_links(message.text))
        html_source, signed_html = privacy.without_signatures(action_service.strip_links(message.html))
        signed = signed or signed_text or signed_html
        html, fallback = scrubber.html(html_source)
        html = privacy.neutral_content_ids(html)
        files = _content(scrubber.text(text) or fallback, html, attachments, data, oversized, dropped)
    except privacy.BodyTooLarge:
        raise ReplyTooLarge(alias.alias_email, correspondent) from None
    if removed or unverifiable:
        _with_notice(data, REMOVED_ATTACHMENT_NOTICE)
        logger.warning("Réponse : pièce(s) jointe(s) retirée(s) : %d contenant l'adresse réelle du titulaire ou un lien de gestion, %d impossible(s) à vérifier.", len(removed), len(unverifiable))
    if signed:
        logger.info("Réponse : signature électronique du titulaire retirée.")
    sent = _send(data, files, domain_service.signer_for(db, alias))
    notify_signature = signed and rate_limit.allow("reply-signature-notice", str(alias.key_id), 1, DAY_SECONDS)
    if removed or unverifiable or notify_signature:
        try:
            email_service.send_reply_attachments_removed(owner, alias.alias_email, correspondent, removed, unverifiable, signature=signed)
        except Exception as exc:
            logger.error("Envoi de l'avis de pièces jointes retirées impossible : %s", type(exc).__name__)
    logger.info("Réponse envoyée depuis l'alias (%d pièce(s) jointe(s)).", sent)
    return {"status": "replied"}


def lost_message(db: Session, message: InboundMessage) -> tuple[str, str, bool] | None:
    recipient, sender = normalize_address(message.recipient), sender_of(message)
    token = reply_service.reply_token(recipient)
    if token is not None:
        found = reply_service.find_route(db, token)
        if found is None or _writing_owner(db, found[0], sender, message) is None:
            return None
        return found[0].alias_email, found[1], True
    alias = db.query(Alias).filter(Alias.alias_email == recipient).first()
    if alias is None or not (sender or _unreadable_from(message)):
        return None
    destination, _ = _admit(db, alias, sender, message)
    if not destination or _screen(db, alias, message)[0] is None:
        return None
    return alias.alias_email, destination, bool(sender)
