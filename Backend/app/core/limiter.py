import ipaddress

from fastapi import Request

from app.core.config import CLIENT_IP_HEADER, TRUSTED_PROXIES

MAX_HEADER_LENGTH = 256


def _normalize(value: str) -> str | None:
    try:
        ip = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return str(ip)


def _trusted_peer(request: Request) -> bool:
    peer = _normalize(request.client.host) if request.client else None
    if not peer:
        return False
    address = ipaddress.ip_address(peer)
    return any(address in network for network in TRUSTED_PROXIES)


def _from_header(request: Request) -> str | None:
    if not CLIENT_IP_HEADER or not _trusted_peer(request):
        return None
    lines = request.headers.getlist(CLIENT_IP_HEADER)
    raw = lines[-1] if lines else ""
    if not raw or len(raw) > MAX_HEADER_LENGTH * 8:
        return None
    if CLIENT_IP_HEADER.lower() == "x-forwarded-for":
        raw = raw.rsplit(",", 1)[-1]
    if len(raw) > MAX_HEADER_LENGTH:
        return None
    return _normalize(raw)


def client_ip(request: Request) -> str:
    from_header = _from_header(request)
    if from_header:
        return from_header
    if request.client:
        return _normalize(request.client.host) or request.client.host
    return "inconnu"


def forwarded_https(request: Request) -> bool:
    if not _trusted_peer(request):
        return False
    value = request.headers.get("x-forwarded-proto", "")
    return value.split(",")[0].strip().lower() == "https"


def rate_bucket(request: Request) -> str:
    address = client_ip(request)
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address
    if isinstance(ip, ipaddress.IPv6Address):
        return str(ipaddress.ip_network(f"{ip}/64", strict=False))
    return address
