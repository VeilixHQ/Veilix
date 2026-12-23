import hashlib
import re
import unicodedata

HEX = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>")
RANGE = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>\s*<([0-9A-Fa-f \t\r\n]++)>\s*(?:<([0-9A-Fa-f \t\r\n]++)>|\[([^\[\]]*+)\])")
SHOWN = re.compile(rb"\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*+\)?)*+\)?|(?<!<)<[0-9A-Fa-f \t\r\n]++>(?!>)", re.S)
SHOWS_TEXT = re.compile(rb"(?:[)>\]]\s*(?:TJ|Tj)|[)>]\s*['\"])(?![A-Za-z])")
CMAP_MARK = b"begincmap"
MAX_CODE = 0xFFFF
MAX_CMAPS = 512
PIECE_COST = 32
PIECE_OPENINGS = (b"(", b"[", b"<")
MAX_MAPPED_CODES = 600_000
MAPPED_COST = 32
MAX_TARGET_BYTES = 512
PASSAGE_CHARACTERS = 250_000
PASSAGE_OVERLAP = 512


class TooMuchText(Exception):
    pass


def from_hex(value: bytes) -> bytes:
    digits = value.translate(None, b" \t\n\r\x0b\x0c")
    try:
        return bytes.fromhex((digits + b"0" * (len(digits) % 2)).decode("ascii"))
    except ValueError:
        return b""


def _blocks(value: bytes, name: bytes):
    opening, closing = b"begin" + name, b"end" + name
    start = value.find(opening)
    while start >= 0:
        body = start + len(opening)
        end = value.find(closing, body)
        if end < 0:
            yield value[body:]
            return
        yield value[body:end]
        start = value.find(opening, end + len(closing))


def _text(value: bytes) -> str:
    raw = from_hex(value)
    if len(raw) > MAX_TARGET_BYTES:
        raise TooMuchText()
    return raw.decode("utf-16-be", "ignore") if len(raw) > 1 else raw.decode("latin-1")


def spend(budget: list[int], amount: int) -> None:
    budget[0] -= amount
    if budget[0] < 0:
        raise TooMuchText()


def _spend_mapped(budget: list[int], mapped: list[int], codes: int, length: int) -> None:
    amount = codes * (1 + length // 32)
    spend(mapped, amount)
    spend(budget, amount * MAPPED_COST)


def _add_range(table: dict[int, str], first: int, last: int, start: bytes | None, listed: bytes | None, budget: list[int], mapped: list[int]) -> None:
    last = min(last, MAX_CODE)
    if listed is not None:
        for offset, match in enumerate(HEX.finditer(listed)):
            if first + offset > last:
                return
            text = _text(match.group(1))
            _spend_mapped(budget, mapped, 1, len(text))
            table[first + offset] = text
        return
    text = _text(start or b"")
    if not text:
        return
    _spend_mapped(budget, mapped, max(last - first, 0) + 1, len(text))
    prefix, base = text[:-1], ord(text[-1])
    for code in range(first, last + 1):
        point = base + code - first
        if point > 0x10FFFF:
            return
        table[code] = prefix + chr(point)


def parse_cmap(value: bytes, budget: list[int], mapped: list[int]) -> tuple[int, dict[int, str]] | None:
    if CMAP_MARK not in value:
        return None
    widths = {len(from_hex(match.group(1))) for block in _blocks(value, b"codespacerange") for match in HEX.finditer(block)}
    table: dict[int, str] = {}
    sources = set()
    for block in _blocks(value, b"bfchar"):
        pairs = [match.group(1) for match in HEX.finditer(block)]
        for source, target in zip(pairs[::2], pairs[1::2]):
            code = from_hex(source)
            sources.add(len(code))
            text = _text(target)
            _spend_mapped(budget, mapped, 1, len(text))
            if len(code) <= 2:
                table[int.from_bytes(code)] = text
    for block in _blocks(value, b"bfrange"):
        for match in RANGE.finditer(block):
            first, last = from_hex(match.group(1)), from_hex(match.group(2))
            sources.add(len(first))
            _add_range(table, int.from_bytes(first), int.from_bytes(last), match.group(3), match.group(4), budget, mapped)
    if not table:
        return None
    width = 1 if (widths or sources) == {1} else 2
    return width, table


def charge(value: bytes, budget: list[int]) -> None:
    spend(budget, sum(value.count(opening) for opening in PIECE_OPENINGS) * PIECE_COST)


def shown_codes(content: bytes, literal) -> bytes:
    if not SHOWS_TEXT.search(content):
        return b""
    pieces = bytearray()
    for match in SHOWN.finditer(content):
        item = match.group(0)
        pieces += literal(item[1:-1] if item.endswith(b")") else item[1:]) if item.startswith(b"(") else from_hex(item[1:-1])
    return bytes(pieces)


def _decode(codes: bytes, width: int, table: dict[int, str]) -> str:
    if width == 1:
        return codes.decode("latin-1").translate(table)
    even = codes[:len(codes) - len(codes) % 2]
    return even.decode("utf-16-be", "surrogatepass").translate(table)


def mark(cmap: tuple[int, dict[int, str]]) -> bytes:
    width, table = cmap
    digest = hashlib.sha256(b"%d" % width)
    for code in sorted(table):
        digest.update(b"%d:%s;" % (code, table[code].encode("utf-8", "surrogatepass")))
    return digest.digest()


def _passages(codes: bytes, width: int, longest: int):
    size = max(PASSAGE_CHARACTERS // longest, 2 * PASSAGE_OVERLAP) * width
    step = size - PASSAGE_OVERLAP * width
    for start in range(0, max(len(codes) - PASSAGE_OVERLAP * width, 1), step):
        yield codes[start:start + size]


def readable(contents: list[bytes], cmaps: list[tuple[int, dict[int, str]]], budget: list[int]):
    if len(cmaps) > MAX_CMAPS:
        raise TooMuchText()
    for width, table in cmaps:
        longest = max(map(len, table.values())) or 1
        for codes in contents:
            for passage in _passages(codes, width, longest):
                text = _decode(passage, width, table)
                spend(budget, max(len(passage), len(text)))
                yield text
                if not text.isascii():
                    normalized = unicodedata.normalize("NFKC", text)
                    spend(budget, max(len(normalized) - len(text), 0))
                    yield normalized
