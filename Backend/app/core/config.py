import base64
import binascii
import ipaddress
import os
import re
from urllib.parse import urlsplit

from dotenv import load_dotenv

load_dotenv(encoding="utf-8-sig")

DATABASE_URL        = os.getenv("DATABASE_URL")
DB_POOL_SIZE        = int(os.getenv("DB_POOL_SIZE", "10"))
DB_POOL_OVERFLOW    = int(os.getenv("DB_POOL_OVERFLOW", "20"))
DB_POOL_TIMEOUT_SECONDS = float(os.getenv("DB_POOL_TIMEOUT_SECONDS", "10"))
DB_SIDE_POOL_SIZE   = int(os.getenv("DB_SIDE_POOL_SIZE", "5"))
DB_REQUEST_SLOTS    = int(os.getenv("DB_REQUEST_SLOTS", "16"))
DB_REQUEST_SLOTS_PER_CALLER = int(os.getenv("DB_REQUEST_SLOTS_PER_CALLER", "6"))
DB_INTERNAL_SLOTS   = int(os.getenv("DB_INTERNAL_SLOTS", "6"))
DB_SLOT_WAIT_SECONDS = float(os.getenv("DB_SLOT_WAIT_SECONDS", "15"))
DOMAIN              = os.getenv("DOMAIN", "alias.veilix.fr")
BRAND_DOMAIN        = os.getenv("BRAND_DOMAIN", "veilix.fr").strip().lower()
STALWART_SMTP_HOST  = os.getenv("STALWART_SMTP_HOST", "").strip()
STALWART_SMTP_PORT  = int(os.getenv("STALWART_SMTP_PORT", "587"))
STALWART_SMTP_USER  = os.getenv("STALWART_SMTP_USER", "").strip()
STALWART_SMTP_PASSWORD = os.getenv("STALWART_SMTP_PASSWORD", "").strip()
STALWART_INBOUND_SECRET = os.getenv("STALWART_INBOUND_SECRET", "").strip()
STALWART_INBOUND_HOST = os.getenv("STALWART_INBOUND_HOST", "").strip()
STALWART_INBOUND_PORT = int(os.getenv("STALWART_INBOUND_PORT", "2525"))
STALWART_INBOUND_MEMORY_MB = int(os.getenv("STALWART_INBOUND_MEMORY_MB", "480"))
REQUEST_BODY_BUDGET_BYTES = int(os.getenv("REQUEST_BODY_BUDGET_MB", "64")) * 1024 * 1024
STALWART_INBOUND_MEMORY_MIN_MB = 16
STALWART_AUTHSERV_ID = os.getenv("STALWART_AUTHSERV_ID", "").strip().lower()
SHARED_SECRET_MIN_LENGTH = 32
ROLE_MAILBOX        = os.getenv("ROLE_MAILBOX", "").strip().lower()
STALWART_INBOUND_SECRET_MIN_LENGTH = SHARED_SECRET_MIN_LENGTH
BOUNCE_ADDRESS      = os.getenv("BOUNCE_ADDRESS", "").strip().lower()
REPLY_DOMAIN        = (os.getenv("REPLY_DOMAIN") or DOMAIN).strip().lower()
SENDING_DOMAIN      = BOUNCE_ADDRESS.rpartition("@")[2] or DOMAIN
SYSTEM_DOMAIN       = (os.getenv("SYSTEM_DOMAIN") or "").strip().lower().strip(".") or SENDING_DOMAIN
INTERNAL_DOMAINS    = {d.strip().lower() for d in (DOMAIN, REPLY_DOMAIN, SENDING_DOMAIN, SYSTEM_DOMAIN) if d and d.strip()}
STATS_API_TOKEN = os.getenv("STATS_API_TOKEN", "").strip()
CUSTOM_DOMAINS_ENABLED = os.getenv("CUSTOM_DOMAINS_ENABLED", "false").strip().lower() in ("1", "true", "yes")
CUSTOM_DOMAINS_MX_HOST = (os.getenv("CUSTOM_DOMAINS_MX_HOST") or STALWART_AUTHSERV_ID).strip().lower().rstrip(".")
CUSTOM_DOMAINS_TEST_ZONE = os.getenv("CUSTOM_DOMAINS_TEST_ZONE", "").strip().lower().strip(".")
FRONTEND_URL        = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
LEGAL_NAME          = os.getenv("LEGAL_NAME", "").strip()
LEGAL_ADDRESS       = os.getenv("LEGAL_ADDRESS", "").strip()
LEGAL_PHONE         = os.getenv("LEGAL_PHONE", "").strip()
LEGAL_SIRET         = os.getenv("LEGAL_SIRET", "").strip()
LEGAL_RCS_CITY      = os.getenv("LEGAL_RCS_CITY", "").strip()
API_HOST            = os.getenv("API_HOST", "").strip().lower().strip("/")
TRUSTPILOT_REVIEW_URL = os.getenv("TRUSTPILOT_REVIEW_URL", "https://fr.trustpilot.com/evaluate/veilix.fr").strip()
ENCRYPTION_KEY      = os.getenv("ENCRYPTION_KEY")
HMAC_SECRET         = os.getenv("HMAC_SECRET")
ADMIN_KEY_IDS       = os.getenv("ADMIN_KEY_IDS", "")
KEK_PROVIDER        = os.getenv("KEK_PROVIDER", "local").strip().lower()
KEK_TRANSIT_ADDR    = os.getenv("KEK_TRANSIT_ADDR", "").strip().rstrip("/")
KEK_TRANSIT_TOKEN   = os.getenv("KEK_TRANSIT_TOKEN", "").strip()
KEK_TRANSIT_MOUNT   = os.getenv("KEK_TRANSIT_MOUNT", "transit").strip().strip("/")
KEK_TRANSIT_KEY     = os.getenv("KEK_TRANSIT_KEY", "veilix").strip()
KEK_SCALEWAY_API    = os.getenv("KEK_SCALEWAY_API", "https://api.scaleway.com").strip().rstrip("/")
KEK_SCALEWAY_REGION = os.getenv("KEK_SCALEWAY_REGION", "fr-par").strip()
KEK_SCALEWAY_KEY_ID = os.getenv("KEK_SCALEWAY_KEY_ID", "").strip()
KEK_SCALEWAY_PREVIOUS_KEY_ID = os.getenv("KEK_SCALEWAY_PREVIOUS_KEY_ID", "").strip()
KEK_SCALEWAY_SECRET_KEY = os.getenv("KEK_SCALEWAY_SECRET_KEY", "").strip()
DEK_CACHE_SECONDS   = int(os.getenv("DEK_CACHE_SECONDS", "300"))
ENCRYPTION_BOUND_ONLY = os.getenv("ENCRYPTION_BOUND_ONLY", "true").strip().lower() in ("1", "true", "yes")
APP_ENV             = os.getenv("APP_ENV", "development").strip().lower()
APP_ENVIRONMENTS    = ("development", "test", "staging", "production")
IS_PRODUCTION       = APP_ENV in ("staging", "production")
CLIENT_IP_HEADER    = os.getenv("CLIENT_IP_HEADER", "").strip()
DEFAULT_TRUSTED_PROXIES = "127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7"


GATEWAY = "passerelle"
ROUTES_FILE = "/proc/net/route"


def default_gateway() -> str:
    with open(ROUTES_FILE) as routes:
        for line in routes.readlines()[1:]:
            fields = line.split()
            if fields[1] == "00000000" and int(fields[3], 16) & 2:
                return str(ipaddress.ip_address(int.from_bytes(bytes.fromhex(fields[2]), "little")))
    raise RuntimeError("TRUSTED_PROXIES=passerelle : aucune passerelle par défaut trouvée.")


def parse_networks(raw: str) -> tuple:
    names = [item.strip() for item in raw.split(",") if item.strip()]
    return tuple(ipaddress.ip_network(default_gateway() if name == GATEWAY else name, strict=False) for name in names)


try:
    TRUSTED_PROXIES = parse_networks(os.getenv("TRUSTED_PROXIES", "").strip() or DEFAULT_TRUSTED_PROXIES)
except ValueError:
    raise RuntimeError("TRUSTED_PROXIES doit être une liste d'adresses ou de réseaux séparés par des virgules, par exemple 127.0.0.1,172.16.0.0/12.") from None
CORS_ORIGINS        = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

if APP_ENV not in APP_ENVIRONMENTS:
    raise RuntimeError("APP_ENV doit valoir « development », « test », « staging » ou « production ».")
if DB_REQUEST_SLOTS + DB_INTERNAL_SLOTS >= DB_POOL_SIZE + DB_POOL_OVERFLOW:
    raise RuntimeError("DB_REQUEST_SLOTS et DB_INTERNAL_SLOTS doivent laisser des connexions libres dans DB_POOL_SIZE + DB_POOL_OVERFLOW.")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL manquante dans les variables d'environnement (.env).")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = "postgresql+psycopg2://" + DATABASE_URL[len("postgresql://"):]
if KEK_PROVIDER not in ("local", "transit", "scaleway"):
    raise RuntimeError("KEK_PROVIDER doit valoir « local », « transit » ou « scaleway ».")
if KEK_PROVIDER == "transit" and not (KEK_TRANSIT_ADDR and KEK_TRANSIT_TOKEN):
    raise RuntimeError("KEK_PROVIDER=transit nécessite KEK_TRANSIT_ADDR et KEK_TRANSIT_TOKEN.")
if KEK_PROVIDER == "scaleway" and not (KEK_SCALEWAY_KEY_ID and KEK_SCALEWAY_SECRET_KEY):
    raise RuntimeError("KEK_PROVIDER=scaleway nécessite KEK_SCALEWAY_KEY_ID et KEK_SCALEWAY_SECRET_KEY.")
if KEK_SCALEWAY_PREVIOUS_KEY_ID and KEK_SCALEWAY_PREVIOUS_KEY_ID == KEK_SCALEWAY_KEY_ID:
    raise RuntimeError("KEK_SCALEWAY_PREVIOUS_KEY_ID doit désigner l'ancienne clé, différente de KEK_SCALEWAY_KEY_ID.")
if APP_ENV == "production" and KEK_PROVIDER == "local":
    raise RuntimeError("En production, la clé maîtresse doit rester hors du serveur : KEK_PROVIDER doit valoir « scaleway » ou « transit ».")
if CUSTOM_DOMAINS_TEST_ZONE and APP_ENV == "production":
    raise RuntimeError("CUSTOM_DOMAINS_TEST_ZONE est réservé aux environnements de test : laissez-le vide en production.")
if IS_PRODUCTION and not HMAC_SECRET:
    raise RuntimeError("Configuration de production incomplète : HMAC_SECRET est obligatoire.")
if IS_PRODUCTION and KEK_PROVIDER == "local" and not ENCRYPTION_KEY:
    raise RuntimeError("Configuration de production incomplète : ENCRYPTION_KEY est obligatoire avec KEK_PROVIDER=local.")


def _stalwart_problem() -> str | None:
    domain = (DOMAIN or "").strip().lower()
    local, _, bounce_domain = BOUNCE_ADDRESS.partition("@")
    if not (STALWART_SMTP_HOST and STALWART_SMTP_USER and STALWART_SMTP_PASSWORD):
        return "STALWART_SMTP_HOST, STALWART_SMTP_USER et STALWART_SMTP_PASSWORD sont obligatoires."
    if len(STALWART_SMTP_PASSWORD) < SHARED_SECRET_MIN_LENGTH:
        return f"STALWART_SMTP_PASSWORD doit contenir au moins {SHARED_SECRET_MIN_LENGTH} caractères."
    if len(STALWART_INBOUND_SECRET) < STALWART_INBOUND_SECRET_MIN_LENGTH:
        return f"STALWART_INBOUND_SECRET doit contenir au moins {STALWART_INBOUND_SECRET_MIN_LENGTH} caractères."
    if not STALWART_INBOUND_HOST:
        return "STALWART_INBOUND_HOST est obligatoire."
    if STALWART_INBOUND_MEMORY_MB < STALWART_INBOUND_MEMORY_MIN_MB:
        return f"STALWART_INBOUND_MEMORY_MB doit valoir au moins {STALWART_INBOUND_MEMORY_MIN_MB}."
    if not STALWART_AUTHSERV_ID:
        return "STALWART_AUTHSERV_ID est obligatoire."
    if not local or "+" in local or bounce_domain != domain:
        return f"BOUNCE_ADDRESS doit être une adresse sans « + » du domaine {domain}."
    if REPLY_DOMAIN != domain:
        return f"REPLY_DOMAIN doit valoir {domain}."
    if SYSTEM_DOMAIN != domain and not re.fullmatch(r"[a-z0-9-]+(\.[a-z0-9-]+)+", SYSTEM_DOMAIN):
        return "SYSTEM_DOMAIN doit être un nom de domaine."
    if CUSTOM_DOMAINS_ENABLED and not CUSTOM_DOMAINS_MX_HOST:
        return "CUSTOM_DOMAINS_MX_HOST est obligatoire avec CUSTOM_DOMAINS_ENABLED=true."
    return None


if IS_PRODUCTION and (_problem := _stalwart_problem()):
    raise RuntimeError("Configuration de production incomplète : " + _problem)


def _master_key_bytes(raw: str | None) -> int:
    value = (raw or "").strip()
    try:
        return len(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
    except (binascii.Error, ValueError):
        return 0


if IS_PRODUCTION and (ENCRYPTION_KEY or KEK_PROVIDER == "local") and _master_key_bytes(ENCRYPTION_KEY) != 32:
    raise RuntimeError("Configuration de production incomplète : ENCRYPTION_KEY doit contenir 32 octets encodés en base64 url-safe.")
if IS_PRODUCTION and KEK_PROVIDER == "transit" and not KEK_TRANSIT_ADDR.startswith("https://"):
    raise RuntimeError("Configuration de production incomplète : KEK_TRANSIT_ADDR doit être une adresse https.")
if IS_PRODUCTION and KEK_PROVIDER == "scaleway" and not KEK_SCALEWAY_API.startswith("https://"):
    raise RuntimeError("Configuration de production incomplète : KEK_SCALEWAY_API doit être une adresse https.")


def _public_https(url: str) -> bool:
    return url.startswith("https://") and not any(host in url for host in ("localhost", "127.0.0.1", "[::1]"))


if IS_PRODUCTION and not (_public_https(FRONTEND_URL) and CORS_ORIGINS and all(_public_https(origin) for origin in CORS_ORIGINS)):
    raise RuntimeError("Configuration de production incomplète : FRONTEND_URL et CORS_ORIGINS doivent être des adresses https publiques.")
if IS_PRODUCTION and not CLIENT_IP_HEADER:
    raise RuntimeError("Configuration de production incomplète : CLIENT_IP_HEADER est obligatoire derrière le proxy de l'hébergeur.")

WEBAUTHN_ORIGIN = (os.getenv("WEBAUTHN_ORIGIN", "").strip() or FRONTEND_URL).rstrip("/")
WEBAUTHN_RP_ID = (os.getenv("WEBAUTHN_RP_ID", "").strip().lower() or (urlsplit(WEBAUTHN_ORIGIN).hostname or "")).rstrip(".")
WEBAUTHN_CHALLENGE_SECONDS = 300
_webauthn_host = urlsplit(WEBAUTHN_ORIGIN).hostname or ""
if not WEBAUTHN_RP_ID or not (_webauthn_host == WEBAUTHN_RP_ID or _webauthn_host.endswith("." + WEBAUTHN_RP_ID)):
    raise RuntimeError("Configuration incohérente : WEBAUTHN_RP_ID doit être le domaine de WEBAUTHN_ORIGIN ou l'un de ses domaines parents.")
if IS_PRODUCTION and not _public_https(WEBAUTHN_ORIGIN):
    raise RuntimeError("Configuration de production incomplète : WEBAUTHN_ORIGIN doit être une adresse https publique.")


def price_list(value: str) -> frozenset[str]:
    return frozenset(price.strip() for price in value.split(",") if price.strip())


def _env_datetime(name: str, default: str = ""):
    from datetime import datetime, timezone
    raw = os.getenv(name)
    raw = (default if raw is None else raw).strip()
    if not raw:
        return None
    value = datetime.fromisoformat(raw)
    if value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _env_flag(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


BETA_PRIVATE_INVITE_TOKEN    = os.getenv("BETA_PRIVATE_INVITE_TOKEN", "").strip()
BETA_PRIVATE_SEATS           = int(os.getenv("BETA_PRIVATE_SEATS", "15"))
BETA_PRIVATE_OPENS_AT        = _env_datetime("BETA_PRIVATE_OPENS_AT", "2026-12-01T00:00:00+01:00")
BETA_PRIVATE_SIGNUPS_CLOSE_AT = _env_datetime("BETA_PRIVATE_SIGNUPS_CLOSE_AT", "2027-01-01T00:00:00+01:00")
BETA_PRIVATE_ENDS_AT         = _env_datetime("BETA_PRIVATE_ENDS_AT", "2027-01-16T00:00:00+01:00")
LAUNCH_AT                    = _env_datetime("LAUNCH_AT", "2027-02-01T00:00:00+01:00")
PUBLIC_BETA_AT               = _env_datetime("PUBLIC_BETA_AT", "2027-01-05T00:00:00+01:00")
VERP_TOKEN_DAYS              = int(os.getenv("VERP_TOKEN_DAYS", "30"))
VERP_LEGACY_ACCEPTED_UNTIL   = _env_datetime("VERP_LEGACY_ACCEPTED_UNTIL", "2027-02-15T00:00:00+01:00")
PASSKEY_LEGACY_ACCEPTED_UNTIL = _env_datetime("PASSKEY_LEGACY_ACCEPTED_UNTIL", "2027-02-01T00:00:00+01:00")
LAUNCH_NOTIFY_ENABLED        = _env_flag("LAUNCH_NOTIFY_ENABLED", True)
STRIPE_API_URL               = os.getenv("STRIPE_API_URL", "https://api.stripe.com").rstrip("/")
STRIPE_API_VERSION           = "2026-12-16.endive"
STRIPE_SECRET_KEY            = os.getenv("STRIPE_SECRET_KEY", "").strip()
STRIPE_WEBHOOK_SECRET        = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
STRIPE_PRICE_PRO_MONTHLY     = os.getenv("STRIPE_PRICE_PRO_MONTHLY", "").strip()
STRIPE_PRICE_PRO_YEARLY      = os.getenv("STRIPE_PRICE_PRO_YEARLY", "").strip()
STRIPE_PRICE_PACK_YEARLY     = os.getenv("STRIPE_PRICE_PACK_YEARLY", "").strip()
STRIPE_PUBLISHABLE_KEY       = os.getenv("STRIPE_PUBLISHABLE_KEY", "").strip()
STRIPE_FORMER_PRICES         = {
    name: price_list(os.getenv(f"{name}_FORMER", ""))
    for name in ("STRIPE_PRICE_PRO_MONTHLY", "STRIPE_PRICE_PRO_YEARLY", "STRIPE_PRICE_PACK_YEARLY")
}
INVOICE_FOOTER               = os.getenv("INVOICE_FOOTER", "").strip() or "TVA non applicable, art. 293 B du CGI"

if IS_PRODUCTION and len(HMAC_SECRET) < SHARED_SECRET_MIN_LENGTH:
    raise RuntimeError(f"Configuration de production incomplète : HMAC_SECRET doit contenir au moins {SHARED_SECRET_MIN_LENGTH} caractères.")
if IS_PRODUCTION and PASSKEY_LEGACY_ACCEPTED_UNTIL is None:
    raise RuntimeError("Configuration de production incomplète : PASSKEY_LEGACY_ACCEPTED_UNTIL doit être une date.")

if IS_PRODUCTION:
    _mode = "live" if APP_ENV == "production" else "test"
    for _name, _value, _kinds in (("STRIPE_SECRET_KEY", STRIPE_SECRET_KEY, ("sk", "rk")), ("STRIPE_PUBLISHABLE_KEY", STRIPE_PUBLISHABLE_KEY, ("pk",))):
        if _value and not _value.startswith(tuple(f"{kind}_{_mode}_" for kind in _kinds)):
            raise RuntimeError(f"Configuration de production incomplète : {_name} doit être une clé Stripe « {_mode} » en {APP_ENV}.")

for _name, _secret in (("STRIPE_WEBHOOK_SECRET", STRIPE_WEBHOOK_SECRET), ("STATS_API_TOKEN", STATS_API_TOKEN)):
    if IS_PRODUCTION and _secret and len(_secret) < SHARED_SECRET_MIN_LENGTH:
        raise RuntimeError(f"Configuration de production incomplète : {_name} doit contenir au moins {SHARED_SECRET_MIN_LENGTH} caractères.")

TRIAL_DAYS                   = int(os.getenv("TRIAL_DAYS", "14"))
TRIAL_CARD_DAYS              = int(os.getenv("TRIAL_CARD_DAYS", "1095"))
BETA_TESTER_FREE_DAYS        = int(os.getenv("BETA_TESTER_FREE_DAYS", "90"))
PACK_SEAT_HOLD_DAYS          = int(os.getenv("PACK_SEAT_HOLD_DAYS", "30"))
PAST_DUE_GRACE_DAYS          = int(os.getenv("PAST_DUE_GRACE_DAYS", "14"))
BETA_CODE_VALID_DAYS         = int(os.getenv("BETA_CODE_VALID_DAYS", "7"))
BETA_SCHEDULER_ENABLED       = _env_flag("BETA_SCHEDULER_ENABLED", True)
BETA_SCHEDULER_INTERVAL_SECONDS = int(os.getenv("BETA_SCHEDULER_INTERVAL_SECONDS", "600"))
ADMIN_ALLOWED_IPS            = {ip.strip() for ip in os.getenv("ADMIN_ALLOWED_IPS", "").split(",") if ip.strip()}
BETA_SIGNUP_GLOBAL_PER_HOUR  = int(os.getenv("BETA_SIGNUP_GLOBAL_PER_HOUR", "60"))
BETA_SIGNUP_PER_IP_PER_DAY   = int(os.getenv("BETA_SIGNUP_PER_IP_PER_DAY", "10"))
REGISTER_GLOBAL_PER_HOUR     = int(os.getenv("REGISTER_GLOBAL_PER_HOUR", "300"))

FORWARD_LIMIT_PER_ALIAS_HOUR = int(os.getenv("FORWARD_LIMIT_PER_ALIAS_HOUR", "60"))
DIRECT_SEND_LIMIT_PER_HOUR = int(os.getenv("DIRECT_SEND_LIMIT_PER_HOUR", "300"))
DIRECT_RECIPIENT_DOMAINS = frozenset(
    domain.strip().lower()
    for domain in os.getenv(
        "DIRECT_RECIPIENT_DOMAINS",
        "outlook.com,outlook.fr,outlook.be,outlook.de,outlook.es,outlook.it,hotmail.com,hotmail.fr,hotmail.be,hotmail.de,"
        "hotmail.es,hotmail.it,hotmail.co.uk,live.com,live.fr,live.be,live.de,live.it,live.co.uk,msn.com,windowslive.com",
    ).split(",")
    if domain.strip()
)
DIRECT_RECIPIENT_MX_SUFFIXES = tuple(
    suffix.strip().lower().strip(".")
    for suffix in os.getenv("DIRECT_RECIPIENT_MX_SUFFIXES", "olc.protection.outlook.com").split(",")
    if suffix.strip()
)
FORWARD_LIMIT_PER_ALIAS_DAY  = int(os.getenv("FORWARD_LIMIT_PER_ALIAS_DAY", "300"))
FORWARD_LIMIT_PER_KEY_DAY    = int(os.getenv("FORWARD_LIMIT_PER_KEY_DAY", "1000"))
FORWARD_LIMIT_PER_SENDER_HOUR = int(os.getenv("FORWARD_LIMIT_PER_SENDER_HOUR", "20"))
FORWARD_LIMIT_PER_SENDER_DAY = int(os.getenv("FORWARD_LIMIT_PER_SENDER_DAY", "200"))
REPLY_LIMIT_PER_KEY_HOUR     = int(os.getenv("REPLY_LIMIT_PER_KEY_HOUR", "30"))
REPLY_LIMIT_PER_KEY_DAY      = int(os.getenv("REPLY_LIMIT_PER_KEY_DAY", "100"))
REPLY_REQUIRE_AUTHENTICATED_SENDER = _env_flag("REPLY_REQUIRE_AUTHENTICATED_SENDER", True)
MAX_FORWARD_HOPS             = int(os.getenv("MAX_FORWARD_HOPS", "3"))
DMARC_ENFORCEMENT            = _env_flag("DMARC_ENFORCEMENT", True)
SPAM_DROP_SCORE              = float(os.getenv("SPAM_DROP_SCORE", "8"))
CATCH_ALL_CREATIONS_PER_DOMAIN_DAY = int(os.getenv("CATCH_ALL_CREATIONS_PER_DOMAIN_DAY", "200"))
CATCH_ALL_CREATIONS_PER_SENDER_DAY = int(os.getenv("CATCH_ALL_CREATIONS_PER_SENDER_DAY", "10"))
CATCH_ALL_MAX_ALIASES_PER_KEY = int(os.getenv("CATCH_ALL_MAX_ALIASES_PER_KEY", "2000"))
