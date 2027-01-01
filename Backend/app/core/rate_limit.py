import hashlib
import hmac
import ipaddress
import math
import secrets

from fastapi import HTTPException, Request
from sqlalchemy import text

from app.core.config import HMAC_SECRET
from app.core.limiter import rate_bucket
from app.core.owners import address_owner, owner_hash
from app.db.session import side_engine

DAILY_LIMIT = 100
DAILY_WINDOW_SECONDS = 24 * 3600
PURGE_ONE_IN = 200
PURGE_AFTER_SECONDS = 2 * 24 * 3600
COARSE_GRAIN_SECONDS = 3600
ACCOUNT_SCOPES = {
    "daily": "key",
    "fwd-sender-hour": "alias",
    "fwd-provider-hour": "alias",
    "fwd-alias-hour": "alias",
    "fwd-alias-day": "alias",
    "fwd-new-from-alias-hour": "alias",
    "fwd-new-prov-alias-hour": "alias",
    "fwd-first-alias-hour": "alias",
    "fwd-burst-alias-hour": "alias",
    "fwd-new-from-alias-day": "alias",
    "fwd-new-prov-alias-day": "alias",
    "fwd-first-alias-day": "alias",
    "fwd-burst-alias-day": "alias",
    "fwd-new-from-key-day": "key",
    "fwd-new-prov-key-day": "key",
    "fwd-first-key-day": "key",
    "fwd-burst-key-day": "key",
    "fwd-waiting-msg": "key",
    "fwd-waiting-large": "key",
    "fwd-waiting-small": "key",
    "fwd-waiting-large-all": "key",
    "fwd-waiting-small-all": "key",
    "fwd-sender-day": "key",
    "fwd-provider-day": "key",
    "fwd-key-day": "key",
    "reply-key-hour": "key",
    "reply-key-day": "key",
    "forward-failure-notice": "key",
    "unreadable-notice": "key",
    "reply-failure-notice": "key",
    "dest-pending-removed": "key",
    "forward-limit-notice": "key",
    "token-destination": "key",
    "protection": "key",
    "account-notice": "key",
    "contract-notice": "key",
    "billing-check": "key",
    "billing-paused": "key",
    "dest-confirm-key": "key",
    "key-rotate-account": "key",
    "reply-signature-notice": "key",
    "complaint-notice": "key",
    "direct-signed-owner": "key",
    "signed-first-owner": "key",
    "catch-all-sender-day": "domain",
    "catch-all-domain-day": "domain",
}
ADDRESS_SCOPES = ("direct-send-origin", "direct-first-origin", "trial-refused")

_START = "CASE WHEN :grain > 0 THEN to_timestamp(floor(extract(epoch FROM now()) / NULLIF(:grain, 0)) * :grain) ELSE now() END"
_EXPIRED = "rate_limits.window_start <= now() - make_interval(secs => :window)"
_UPSERT = f"""
    INSERT INTO rate_limits (bucket, window_start, hits, expires_at, owner_hash)
    VALUES (:bucket, {_START}, 1, {_START} + make_interval(secs => :window), :owner)
    ON CONFLICT (bucket) DO UPDATE SET
        hits = CASE WHEN {_EXPIRED} THEN 1 ELSE rate_limits.hits + 1 END,
        window_start = CASE WHEN {_EXPIRED} THEN EXCLUDED.window_start ELSE rate_limits.window_start END,
        expires_at = CASE WHEN {_EXPIRED} THEN EXCLUDED.expires_at
                          ELSE rate_limits.window_start + make_interval(secs => :window) END
"""
_HIT = text(
    _UPSERT
    + "    RETURNING hits, EXTRACT(EPOCH FROM (window_start + make_interval(secs => :window) - now()))\n"
)
_RESERVE = text(
    _UPSERT
    + f"    WHERE {_EXPIRED} OR rate_limits.hits < :limit\n"
    + "    RETURNING window_start\n"
)
_RELEASE = text(
    "UPDATE rate_limits SET hits = hits - 1 WHERE bucket = :bucket AND window_start = :window_start AND hits > 0"
)
_PURGE = text("DELETE FROM rate_limits WHERE expires_at < now() OR window_start < now() - make_interval(secs => :age)")
_FORGET = text("DELETE FROM rate_limits WHERE owner_hash = ANY(:owners)")
_SETTLE = text("DELETE FROM rate_limits WHERE bucket = :bucket")
_PEEK = text(
    "SELECT hits FROM rate_limits WHERE bucket = :bucket AND window_start > now() - make_interval(secs => :window)"
)


def _bucket(scope: str, identifier: str) -> str:
    digest = hmac.new((HMAC_SECRET or "").encode(), f"{scope}:{identifier}".encode(), hashlib.sha256).hexdigest()
    return f"{scope}:{digest[:40]}"


def _grain(scope: str, window_seconds: int) -> int:
    if scope not in ACCOUNT_SCOPES and scope not in ADDRESS_SCOPES:
        return 0
    return min(window_seconds, COARSE_GRAIN_SECONDS)


def _owner(scope: str, identifier: str) -> str | None:
    if scope in ADDRESS_SCOPES:
        return address_owner(identifier)
    kind = ACCOUNT_SCOPES.get(scope)
    if kind is None:
        return None
    return owner_hash(f"limit-{kind}", identifier.removeprefix("account:").partition(":")[0])


def owners_of(keys=(), aliases=(), domains=()) -> list[str]:
    pairs = [*(("key", value) for value in keys), *(("alias", value) for value in aliases), *(("domain", value) for value in domains)]
    return [owner for owner in (owner_hash(f"limit-{kind}", value) for kind, value in pairs) if owner]


def forget_owners(owners: list[str]) -> int:
    if not owners:
        return 0
    with side_engine.begin() as conn:
        return conn.execute(_FORGET, {"owners": list(owners)}).rowcount


def forget(scope: str, identifier: str) -> None:
    with side_engine.begin() as conn:
        conn.execute(_SETTLE, {"bucket": _bucket(scope, identifier)})


def _params(scope: str, identifier: str, window_seconds: int) -> dict:
    if window_seconds > PURGE_AFTER_SECONDS:
        raise ValueError(f"Fenêtre plus longue que la conservation des compteurs : {scope}")
    return {"bucket": _bucket(scope, identifier), "window": window_seconds, "grain": _grain(scope, window_seconds), "owner": _owner(scope, identifier)}


def _record(scope: str, identifier: str, window_seconds: int) -> tuple[int, float]:
    with side_engine.begin() as conn:
        hits, remaining = conn.execute(_HIT, _params(scope, identifier, window_seconds)).one()
        if secrets.randbelow(PURGE_ONE_IN) == 0:
            conn.execute(_PURGE, {"age": PURGE_AFTER_SECONDS})
    return hits, float(remaining)


def allow(scope: str, identifier: str, limit: int, window_seconds: int) -> bool:
    return _record(scope, identifier, window_seconds)[0] <= limit


def reserve(scope: str, identifier: str, limit: int, window_seconds: int) -> tuple[str, object] | None:
    if limit < 1:
        return None
    params = _params(scope, identifier, window_seconds)
    with side_engine.begin() as conn:
        window_start = conn.execute(_RESERVE, {**params, "limit": limit}).scalar()
        if secrets.randbelow(PURGE_ONE_IN) == 0:
            conn.execute(_PURGE, {"age": PURGE_AFTER_SECONDS})
    if window_start is None:
        return None
    return params["bucket"], window_start


def release(reservations) -> None:
    taken = [item for item in reservations if item is not None]
    if not taken:
        return
    with side_engine.begin() as conn:
        for bucket, window_start in taken:
            conn.execute(_RELEASE, {"bucket": bucket, "window_start": window_start})


def settle(reservation) -> None:
    with side_engine.begin() as conn:
        conn.execute(_SETTLE, {"bucket": reservation[0]})


def purge_expired() -> int:
    with side_engine.begin() as conn:
        return conn.execute(_PURGE, {"age": PURGE_AFTER_SECONDS}).rowcount


def record(scope: str, identifier: str, window_seconds: int) -> int:
    return _record(scope, identifier, window_seconds)[0]


def count(scope: str, identifier: str, window_seconds: int) -> int:
    with side_engine.connect() as conn:
        hits = conn.execute(_PEEK, {"bucket": _bucket(scope, identifier), "window": window_seconds}).scalar()
    return hits or 0


def hit(scope: str, identifier: str, limit: int, window_seconds: int, detail: str) -> None:
    hits, remaining = _record(scope, identifier, window_seconds)
    if hits > limit:
        raise HTTPException(
            status_code=429,
            detail=detail,
            headers={"Retry-After": str(max(math.ceil(float(remaining)), 1))},
        )


def reserve_or_refuse(scope: str, identifier: str, limit: int, window_seconds: int, detail: str):
    reservation = reserve(scope, identifier, limit, window_seconds)
    if reservation is None:
        raise HTTPException(status_code=429, detail=detail, headers={"Retry-After": str(window_seconds)})
    return reservation


def enforce_daily_limit(key_id: str) -> None:
    hit(
        "daily",
        key_id,
        DAILY_LIMIT,
        DAILY_WINDOW_SECONDS,
        f"Limite de {DAILY_LIMIT} actions/24h atteinte. Reessayez plus tard.",
    )


def enforce_protection_limit(key_id: str) -> None:
    hit("protection", key_id, DAILY_LIMIT, DAILY_WINDOW_SECONDS, f"Limite de {DAILY_LIMIT} actions/24h atteinte. Reessayez plus tard.")


WIDE_IPV6_PREFIX = 48
WIDE_IPV6_FACTOR = 4
BLOCK_PREFIXES = {4: 16, 6: 32}


def _wide_ipv6_bucket(bucket: str) -> str | None:
    try:
        network = ipaddress.ip_network(bucket, strict=False)
    except ValueError:
        return None
    if network.version != 6:
        return None
    return str(network.supernet(new_prefix=WIDE_IPV6_PREFIX))


def network_of(request: Request) -> str:
    bucket = rate_bucket(request)
    return _wide_ipv6_bucket(bucket) or bucket


def block_of(network: str) -> str:
    try:
        parsed = ipaddress.ip_network(network, strict=False)
    except ValueError:
        return network
    return str(parsed.supernet(new_prefix=min(BLOCK_PREFIXES[parsed.version], parsed.prefixlen)))


def ip_limit(scope: str, limit: int, window_seconds: int):
    def dependency(request: Request) -> None:
        bucket = rate_bucket(request)
        hit(scope, bucket, limit, window_seconds, "Trop de requêtes. Réessayez plus tard.")
        wide = _wide_ipv6_bucket(bucket)
        if wide:
            hit(f"{scope}:wide", wide, limit * WIDE_IPV6_FACTOR, window_seconds, "Trop de requêtes. Réessayez plus tard.")
    return dependency
