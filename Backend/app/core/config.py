import base64
import binascii
import os
from dotenv import load_dotenv

load_dotenv(encoding="utf-8-sig")

DATABASE_URL        = os.getenv("DATABASE_URL")
DOMAIN              = os.getenv("DOMAIN", "alias.veilix.fr")
BRAND_DOMAIN        = os.getenv("BRAND_DOMAIN", "veilix.fr").strip().lower()
MAILGUN_API_KEY     = os.getenv("MAILGUN_API_KEY")
MAILGUN_DOMAIN      = os.getenv("MAILGUN_DOMAIN")
MAILGUN_SIGNING_KEY = os.getenv("MAILGUN_SIGNING_KEY", "").strip()
MAILGUN_API_URL     = os.getenv("MAILGUN_API_URL", "https://api.eu.mailgun.net").rstrip("/")
REPLY_DOMAIN        = (os.getenv("REPLY_DOMAIN") or MAILGUN_DOMAIN or DOMAIN).strip().lower()
INTERNAL_DOMAINS    = {d.strip().lower() for d in (DOMAIN, MAILGUN_DOMAIN, REPLY_DOMAIN) if d and d.strip()}
STATS_API_TOKEN = os.getenv("STATS_API_TOKEN", "").strip()
CUSTOM_DOMAINS_ENABLED = os.getenv("CUSTOM_DOMAINS_ENABLED", "false").strip().lower() in ("1", "true", "yes")
FRONTEND_URL        = os.getenv("FRONTEND_URL", "http://localhost:3000").rstrip("/")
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
KEK_SCALEWAY_SECRET_KEY = os.getenv("KEK_SCALEWAY_SECRET_KEY", "").strip()
DEK_CACHE_SECONDS   = int(os.getenv("DEK_CACHE_SECONDS", "300"))
APP_ENV             = os.getenv("APP_ENV", "development").strip().lower()
APP_ENVIRONMENTS    = ("development", "test", "staging", "production")
IS_PRODUCTION       = APP_ENV in ("staging", "production")
CLIENT_IP_HEADER    = os.getenv("CLIENT_IP_HEADER", "").strip()
CORS_ORIGINS        = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if origin.strip()
]

if APP_ENV not in APP_ENVIRONMENTS:
    raise RuntimeError("APP_ENV doit valoir « development », « test », « staging » ou « production ».")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL manquante dans les variables d'environnement (.env).")
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://"):]
if KEK_PROVIDER not in ("local", "transit", "scaleway"):
    raise RuntimeError("KEK_PROVIDER doit valoir « local », « transit » ou « scaleway ».")
if KEK_PROVIDER == "transit" and not (KEK_TRANSIT_ADDR and KEK_TRANSIT_TOKEN):
    raise RuntimeError("KEK_PROVIDER=transit nécessite KEK_TRANSIT_ADDR et KEK_TRANSIT_TOKEN.")
if KEK_PROVIDER == "scaleway" and not (KEK_SCALEWAY_KEY_ID and KEK_SCALEWAY_SECRET_KEY):
    raise RuntimeError("KEK_PROVIDER=scaleway nécessite KEK_SCALEWAY_KEY_ID et KEK_SCALEWAY_SECRET_KEY.")
if APP_ENV == "production" and KEK_PROVIDER == "local":
    raise RuntimeError("En production, la clé maîtresse doit rester hors du serveur : KEK_PROVIDER doit valoir « scaleway » ou « transit ».")
if IS_PRODUCTION and not all((ENCRYPTION_KEY, HMAC_SECRET, MAILGUN_SIGNING_KEY, MAILGUN_API_KEY, MAILGUN_DOMAIN)):
    raise RuntimeError("Configuration de production incomplète : ENCRYPTION_KEY, HMAC_SECRET et les variables Mailgun sont obligatoires.")


def _master_key_bytes(raw: str | None) -> int:
    value = (raw or "").strip()
    try:
        return len(base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)))
    except (binascii.Error, ValueError):
        return 0


if IS_PRODUCTION and _master_key_bytes(ENCRYPTION_KEY) != 32:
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
LAUNCH_NOTIFY_ENABLED        = _env_flag("LAUNCH_NOTIFY_ENABLED", True)
STRIPE_API_URL               = os.getenv("STRIPE_API_URL", "https://api.stripe.com").rstrip("/")
STRIPE_SECRET_KEY            = os.getenv("STRIPE_SECRET_KEY", "").strip()
STRIPE_WEBHOOK_SECRET        = os.getenv("STRIPE_WEBHOOK_SECRET", "").strip()
STRIPE_PRICE_PRO_MONTHLY     = os.getenv("STRIPE_PRICE_PRO_MONTHLY", "").strip()
STRIPE_PRICE_PRO_YEARLY      = os.getenv("STRIPE_PRICE_PRO_YEARLY", "").strip()
STRIPE_PRICE_PACK_YEARLY     = os.getenv("STRIPE_PRICE_PACK_YEARLY", "").strip()
TRIAL_DAYS                   = int(os.getenv("TRIAL_DAYS", "14"))
BETA_TESTER_FREE_DAYS        = int(os.getenv("BETA_TESTER_FREE_DAYS", "90"))
BETA_CODE_VALID_DAYS         = int(os.getenv("BETA_CODE_VALID_DAYS", "7"))
BETA_SCHEDULER_ENABLED       = _env_flag("BETA_SCHEDULER_ENABLED", True)
BETA_SCHEDULER_INTERVAL_SECONDS = int(os.getenv("BETA_SCHEDULER_INTERVAL_SECONDS", "600"))
ADMIN_ALLOWED_IPS            = {ip.strip() for ip in os.getenv("ADMIN_ALLOWED_IPS", "").split(",") if ip.strip()}
BETA_SIGNUP_GLOBAL_PER_HOUR  = int(os.getenv("BETA_SIGNUP_GLOBAL_PER_HOUR", "60"))
BETA_SIGNUP_PER_IP_PER_DAY   = int(os.getenv("BETA_SIGNUP_PER_IP_PER_DAY", "10"))

FORWARD_LIMIT_PER_ALIAS_HOUR = int(os.getenv("FORWARD_LIMIT_PER_ALIAS_HOUR", "60"))
FORWARD_LIMIT_PER_KEY_DAY    = int(os.getenv("FORWARD_LIMIT_PER_KEY_DAY", "1000"))
FORWARD_LIMIT_PER_SENDER_HOUR = int(os.getenv("FORWARD_LIMIT_PER_SENDER_HOUR", "20"))
FORWARD_LIMIT_PER_SENDER_DAY = int(os.getenv("FORWARD_LIMIT_PER_SENDER_DAY", "200"))
REPLY_LIMIT_PER_KEY_HOUR     = int(os.getenv("REPLY_LIMIT_PER_KEY_HOUR", "30"))
REPLY_LIMIT_PER_KEY_DAY      = int(os.getenv("REPLY_LIMIT_PER_KEY_DAY", "100"))
REPLY_REQUIRE_AUTHENTICATED_SENDER = _env_flag("REPLY_REQUIRE_AUTHENTICATED_SENDER", True)
MAX_FORWARD_HOPS             = int(os.getenv("MAX_FORWARD_HOPS", "3"))
DMARC_ENFORCEMENT            = _env_flag("DMARC_ENFORCEMENT", True)
MAILGUN_SETTINGS_CHECK       = _env_flag("MAILGUN_SETTINGS_CHECK", IS_PRODUCTION)
SPAM_DROP_SCORE              = float(os.getenv("SPAM_DROP_SCORE", "8"))
WEBHOOK_BAD_SIGNATURES_PER_HOUR = int(os.getenv("WEBHOOK_BAD_SIGNATURES_PER_HOUR", "20"))
CATCH_ALL_CREATIONS_PER_DOMAIN_DAY = int(os.getenv("CATCH_ALL_CREATIONS_PER_DOMAIN_DAY", "200"))
CATCH_ALL_MAX_ALIASES_PER_KEY = int(os.getenv("CATCH_ALL_MAX_ALIASES_PER_KEY", "2000"))
