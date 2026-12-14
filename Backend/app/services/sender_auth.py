import json
import logging
import re
from email.utils import getaddresses, parseaddr

import idna
from publicsuffixlist import PublicSuffixList

SPF_HEADER = "x-mailgun-spf"
DKIM_RESULT_HEADER = "x-mailgun-dkim-check-result"
DKIM_SIGNATURE_HEADER = "dkim-signature"
VERDICT_HEADERS = (SPF_HEADER, DKIM_RESULT_HEADER, "x-mailgun-sflag", "x-mailgun-sscore")

DOMAIN_FORM = re.compile(r"^[a-z0-9_-]+(\.[a-z0-9_-]+)*$")

logger = logging.getLogger("veilix.sender_auth")
_SUFFIXES = PublicSuffixList()


def parse_headers(raw) -> list[tuple[str, str]]:
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            return []
    if not isinstance(raw, list):
        return []
    return [
        (item[0], item[1])
        for item in raw
        if isinstance(item, (list, tuple)) and len(item) == 2 and all(isinstance(part, str) for part in item)
    ]


def _values(headers: list[tuple[str, str]], name: str) -> list[str]:
    return [value.strip() for key, value in headers if key.strip().lower() == name]


def _domain(address: str) -> str:
    return parseaddr(address or "")[1].strip().lower().rpartition("@")[2]


def comparable_domain(domain: str) -> str:
    domain = (domain or "").strip().rstrip(".").lower()
    if not domain:
        return ""
    if not domain.isascii():
        try:
            domain = idna.encode(domain, uts46=True).decode("ascii")
        except UnicodeError:
            return ""
    return domain if DOMAIN_FORM.match(domain) else ""


def single_address(value: str) -> str:
    pairs = getaddresses([value or ""])
    if len(pairs) != 1:
        return ""
    address = pairs[0][1].strip()
    local, at, domain = address.rpartition("@")
    if not at or not local or not comparable_domain(domain):
        return ""
    return address.lower()


def dmarc_aligned(from_address: str, dmarc_domain: str | None) -> bool:
    address = single_address(from_address) if dmarc_domain else ""
    domain = comparable_domain(address.rpartition("@")[2]) if address else ""
    return bool(domain) and domain == comparable_domain(dmarc_domain or "")


def organizational_domain(domain: str) -> str | None:
    domain = (domain or "").strip().lower().rstrip(".")
    if not domain:
        return None
    return _SUFFIXES.privatesuffix(domain)


def _aligned(first: str, second: str) -> bool:
    organization = organizational_domain(first)
    return organization is not None and organization == organizational_domain(second)


def _signing_domain(signature: str) -> str:
    for tag in signature.split(";"):
        name, _, value = tag.strip().partition("=")
        if name.strip().lower() == "d":
            return "".join(value.split()).lower()
    return ""


def _single_verdict(headers: list[tuple[str, str]], name: str) -> str | None:
    values = _values(headers, name)
    if len(values) > 1:
        raise ValueError("verdict ambigu")
    return values[0].lower() if values else None


def without_verdicts(headers: list[tuple[str, str]]) -> list[tuple[str, str]]:
    return [(key, value) for key, value in headers if key.strip().lower() not in VERDICT_HEADERS]


def with_trusted_verdicts(headers: list[tuple[str, str]], spf: str | None, dkim: str | None, spam: bool = False, score: float | None = None) -> list[tuple[str, str]]:
    trusted = without_verdicts(headers)
    if spf:
        trusted.append((SPF_HEADER, spf))
    if dkim:
        trusted.append((DKIM_RESULT_HEADER, dkim))
    trusted.append(("x-mailgun-sflag", "Yes" if spam else "No"))
    if score is not None:
        trusted.append(("x-mailgun-sscore", f"{score:.2f}"))
    return trusted


def with_trusted_signatures(headers: list[tuple[str, str]], domains: tuple[str, ...]) -> list[tuple[str, str]]:
    kept = [(key, value) for key, value in headers if key.strip().lower() != DKIM_SIGNATURE_HEADER]
    return kept + [(DKIM_SIGNATURE_HEADER, f"d={domain}") for domain in domains]


def has_verdict(headers: list[tuple[str, str]]) -> bool:
    return bool(_values(headers, SPF_HEADER) or _values(headers, DKIM_RESULT_HEADER))


def _verdicts(headers: list[tuple[str, str]]) -> tuple[str | None, str | None] | None:
    try:
        return _single_verdict(headers, SPF_HEADER), _single_verdict(headers, DKIM_RESULT_HEADER)
    except ValueError:
        return None


def ambiguous_verdict(headers: list[tuple[str, str]]) -> bool:
    return _verdicts(headers) is None


def _authenticated(headers: list[tuple[str, str]], from_address: str, envelope_sender: str, every_signature: bool) -> bool:
    verdicts = _verdicts(headers)
    if verdicts is None:
        return False
    spf, dkim = verdicts
    from_domain = _domain(from_address)
    if not from_domain:
        return False
    if spf == "pass" and _aligned(_domain(envelope_sender), from_domain):
        return True
    if dkim != "pass":
        return False
    aligned = [_aligned(_signing_domain(value), from_domain) for value in _values(headers, DKIM_SIGNATURE_HEADER)]
    return bool(aligned) and (all(aligned) if every_signature else any(aligned))


def sender_authenticated(headers: list[tuple[str, str]], from_address: str, envelope_sender: str, dmarc_domain: str | None = None, dmarc_failed: bool = False) -> bool:
    if dmarc_aligned(from_address, dmarc_domain):
        return True
    if dmarc_failed:
        return False
    return _authenticated(headers, from_address, envelope_sender, every_signature=True)


def obviously_spoofed(headers: list[tuple[str, str]]) -> bool:
    verdicts = _verdicts(headers)
    if verdicts is None:
        return True
    spf, dkim = verdicts
    return spf == "fail" and dkim != "pass"


def _worst_verdict(headers: list[tuple[str, str]], name: str) -> str | None:
    values = [value.lower() for value in _values(headers, name)]
    if "fail" in values:
        return "fail"
    return next((value for value in values if value != "pass"), values[0] if values else None)


def spoofed_despite_injection(headers: list[tuple[str, str]]) -> bool:
    return _worst_verdict(headers, SPF_HEADER) == "fail" and _worst_verdict(headers, DKIM_RESULT_HEADER) != "pass"


AUTO_PRECEDENCE = ("bulk", "junk", "auto_reply")
MAX_COUNTED_HOPS = 99
HOPS_HEADER = "x-veilix-hops"

AUTHENTICATED = "authenticated"
UNVERIFIED = "unverified"
SUSPECT = "suspect"
REJECTED = "rejected"
UNKNOWN = "unknown"


def message_id(headers: list[tuple[str, str]]) -> str:
    values = _values(headers, "message-id")
    return values[0] if values else ""


def hops(headers: list[tuple[str, str]]) -> int:
    counted = 0
    for value in _values(headers, HOPS_HEADER):
        counted = max(counted, min(int(value), MAX_COUNTED_HOPS) if value.isascii() and value.isdigit() else 1)
    return counted


def received_count(headers: list[tuple[str, str]]) -> int:
    return len(_values(headers, "received"))


def auto_submitted(headers: list[tuple[str, str]]) -> bool:
    if any(value.split(";")[0].strip().lower() != "no" for value in _values(headers, "auto-submitted")):
        return True
    if _values(headers, "x-autoreply") or _values(headers, "x-autorespond"):
        return True
    if any("all" in value.lower() for value in _values(headers, "x-auto-response-suppress")):
        return True
    return any(value.lower() in AUTO_PRECEDENCE for value in _values(headers, "precedence"))


def spam_verdict(headers: list[tuple[str, str]]) -> tuple[bool, float | None]:
    flagged = any(value.lower() == "yes" for value in _values(headers, "x-mailgun-sflag"))
    scores = []
    for value in _values(headers, "x-mailgun-sscore"):
        try:
            scores.append(float(value))
        except ValueError:
            continue
    return flagged, max(scores) if scores else None


def loosely_authenticated(headers: list[tuple[str, str]], from_address: str, envelope_sender: str) -> bool:
    return _authenticated(headers, from_address, envelope_sender, every_signature=False)


def forward_trust(headers: list[tuple[str, str]], from_address: str, envelope_sender: str, policy_of, dmarc_domain: str | None = None, dmarc_failed: bool = False) -> str:
    if dmarc_aligned(from_address, dmarc_domain):
        return AUTHENTICATED
    if not has_verdict(headers):
        return UNKNOWN
    if sender_authenticated(headers, from_address, envelope_sender, dmarc_failed=dmarc_failed):
        return AUTHENTICATED
    policy = policy_of(_domain(from_address)) if policy_of else None
    if ambiguous_verdict(headers):
        logger.warning("Verdict SPF/DKIM en double : en-tête d'authentification probablement injecté par l'expéditeur.")
        return REJECTED if policy == "reject" or spoofed_despite_injection(headers) else SUSPECT
    if loosely_authenticated(headers, from_address, envelope_sender):
        logger.info("Expéditeur non vérifié : signatures DKIM mixtes, alignée et non alignée (politique DMARC : %s).", policy or "aucune")
        return SUSPECT
    if policy == "reject" or obviously_spoofed(headers):
        return REJECTED
    if policy == "quarantine":
        return SUSPECT
    return UNVERIFIED
