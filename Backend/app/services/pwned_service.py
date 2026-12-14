import re
from time import monotonic

import httpx

RANGE_URL = "https://api.pwnedpasswords.com/range/{}"
PREFIX_PATTERN = re.compile(r"[0-9A-F]{5}")
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
TOTAL_TIMEOUT_SECONDS = 10.0
TRANSPORT: httpx.BaseTransport | None = None


class PwnedUnavailable(Exception):
    pass


def valid_prefix(prefix: str) -> str | None:
    value = (prefix or "").upper()
    return value if PREFIX_PATTERN.fullmatch(value) else None


def fetch_range(prefix: str) -> str:
    deadline = monotonic() + TOTAL_TIMEOUT_SECONDS
    with httpx.Client(transport=TRANSPORT, timeout=5.0) as client:
        with client.stream("GET", RANGE_URL.format(prefix), headers={"Add-Padding": "true", "User-Agent": "Veilix"}) as response:
            response.raise_for_status()
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > MAX_RESPONSE_BYTES:
                    raise PwnedUnavailable("réponse trop volumineuse")
                if monotonic() > deadline:
                    raise PwnedUnavailable("délai total dépassé")
            return body.decode(response.encoding or "utf-8", errors="replace")


def password_range(prefix: str) -> str:
    try:
        return fetch_range(prefix)
    except httpx.HTTPError as exc:
        raise PwnedUnavailable from exc
