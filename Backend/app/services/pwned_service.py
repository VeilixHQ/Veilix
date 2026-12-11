import re

import httpx

RANGE_URL = "https://api.pwnedpasswords.com/range/{}"
PREFIX_PATTERN = re.compile(r"[0-9A-F]{5}")


class PwnedUnavailable(Exception):
    pass


def valid_prefix(prefix: str) -> str | None:
    value = (prefix or "").upper()
    return value if PREFIX_PATTERN.fullmatch(value) else None


def fetch_range(prefix: str) -> str:
    response = httpx.get(RANGE_URL.format(prefix), headers={"Add-Padding": "true", "User-Agent": "Veilix"}, timeout=5.0)
    response.raise_for_status()
    return response.text


def password_range(prefix: str) -> str:
    try:
        return fetch_range(prefix)
    except httpx.HTTPError as exc:
        raise PwnedUnavailable from exc
