import logging
import threading
import time

import httpx

from app.core import config
from app.core.encryption import hash_email

logger = logging.getLogger("veilix.mailgun")

TAGGING_ACTION = "tag"
CACHE_SECONDS = 3600
RETRY_SECONDS = 300

_lock = threading.Lock()
_cache: dict[str, tuple[float, bool | None]] = {}


def _label(domain: str) -> str:
    if domain in config.INTERNAL_DOMAINS:
        return domain
    return f"le domaine personnalisé {hash_email(f'log-domain:{domain}')[:12]}"


def _spam_action(domain: str) -> str | None:
    try:
        response = httpx.get(
            f"{config.MAILGUN_API_URL}/v4/domains/{domain}",
            auth=("api", config.MAILGUN_API_KEY or ""),
            timeout=httpx.Timeout(5.0, connect=3.0),
        )
    except httpx.HTTPError as exc:
        logger.warning("Lecture de la configuration Mailgun impossible : %s", type(exc).__name__)
        return None
    if response.status_code != 200:
        logger.warning("Lecture de la configuration Mailgun refusée (HTTP %d).", response.status_code)
        return None
    try:
        return str(response.json()["domain"].get("spam_action") or "")
    except (ValueError, KeyError, TypeError, AttributeError):
        return None


def _tagging(domain: str) -> bool | None:
    action = _spam_action(domain)
    if action is None:
        return None
    if action != TAGGING_ACTION:
        logger.error(
            "Filtre Mailgun inactif sur %s (%s) : verdicts SPF/DKIM ignorés, activer « Mark spam with MIME headers ».",
            _label(domain),
            action or "inconnu",
        )
        return False
    return True


def verdicts_disabled(domain: str) -> bool:
    domain = (domain or "").strip().lower()
    if not config.MAILGUN_SETTINGS_CHECK or not config.MAILGUN_API_KEY or not domain:
        return False
    now = time.monotonic()
    with _lock:
        cached = _cache.get(domain)
    if cached and cached[0] > now:
        return cached[1] is not True
    tagging = _tagging(domain)
    if tagging is None:
        logger.error("Configuration Mailgun illisible pour %s : verdicts SPF/DKIM ignorés par précaution.", _label(domain))
    with _lock:
        _cache[domain] = (now + (RETRY_SECONDS if tagging is None else CACHE_SECONDS), tagging)
    return tagging is not True


def clear_cache() -> None:
    with _lock:
        _cache.clear()
