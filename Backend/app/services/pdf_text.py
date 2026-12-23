import hashlib
import re
import unicodedata

HEX = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>")
RANGE = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>\s*<([0-9A-Fa-f \t\r\n]++)>\s*(?:<([0-9A-Fa-f \t\r\n]++)>|\[([^\[\]]*+)\])")
SHOWN = re.compile(rb"\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*+\)?)*+\)?|(?<!<)<[0-9A-Fa-f \t\r\n]++>(?!>)", re.S)
SHOWS_TEXT = re.compile(rb"(?:[)>\]]\s*(?:TJ|Tj)|[)>]\s*['\"])(?![A-Za-z])")
CMAP_MARK = b"begincmap"
MAX_CODE = 0xFFFF
SINGLE_OFFSET = 0xF0000
SINGLES = {code: SINGLE_OFFSET + code for code in range(256)}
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


def _single_codes(limits: list[bytes]) -> bytes:
    codes = set()
    for first, last in zip(limits[::2], limits[1::2]):
        if len(first) == len(last) == 1:
            codes.update(range(first[0], last[0] + 1))
    return bytes(sorted(codes))


def parse_cmap(value: bytes, budget: list[int], mapped: list[int]) -> list[tuple[int | bytes, dict[int, str]]]:
    if CMAP_MARK not in value:
        return []
    limits = [from_hex(match.group(1)) for block in _blocks(value, b"codespacerange") for match in HEX.finditer(block)]
    table: dict[int, str] = {}
    mixed: dict[int, str] = {}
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
                mixed[int.from_bytes(code) + SINGLE_OFFSET * (len(code) == 1)] = text
    for block in _blocks(value, b"bfrange"):
        for match in RANGE.finditer(block):
            first, last = from_hex(match.group(1)), from_hex(match.group(2))
            sources.add(len(first))
            added: dict[int, str] = {}
            _add_range(added, int.from_bytes(first), int.from_bytes(last), match.group(3), match.group(4), budget, mapped)
            table.update(added)
            offset = SINGLE_OFFSET * (len(first) == 1)
            mixed.update({code + offset: text for code, text in added.items()} if offset else added)
    if not table:
        return []
    widths = {len(limit) for limit in limits}
    if (widths | sources) >= {1, 2}:
        singles = _single_codes(limits)
        return [(1, table), (2, table), *([(singles, mixed)] if singles else [])]
    return [(1 if (widths or sources) == {1} else 2, table)]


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


def _pairs(codes: bytes) -> str:
    even = len(codes) - len(codes) % 2
    wide = bytearray(even * 2)
    wide[2::4] = codes[0:even:2]
    wide[3::4] = codes[1:even:2]
    return wide.decode("utf-32-be", "surrogatepass")


def _runs(codes: bytes, singles: bytes, budget: list[int]):
    members = b"[" + b"".join(b"\\x%02x" % code for code in singles) + b"]"
    for match in re.finditer(b"(" + members + b"{1,60000}+)|(?:(?!" + members + b")[\\x00-\\xff]{2}){1,60000}+", codes):
        spend(budget, PIECE_COST)
        run = match.group(0)
        yield run.decode("latin-1").translate(SINGLES) if match.group(1) else _pairs(run)


def mark(cmap: tuple[int | bytes, dict[int, str]]) -> bytes:
    width, table = cmap
    digest = hashlib.sha256(repr(width).encode())
    for code in sorted(table):
        digest.update(b"%d:%s;" % (code, table[code].encode("utf-8", "surrogatepass")))
    return digest.digest()


def _passages(codes: bytes, width: int | bytes, longest: int, budget: list[int]):
    size = max(PASSAGE_CHARACTERS // longest, 2 * PASSAGE_OVERLAP)
    if isinstance(width, bytes):
        held = ""
        for run in _runs(codes, width, budget):
            for start in range(0, len(run), size):
                held += run[start:start + size]
                if len(held) >= size:
                    yield held
                    held = held[-PASSAGE_OVERLAP:]
        yield held
        return
    step = size - PASSAGE_OVERLAP
    for start in range(0, max(len(codes) - PASSAGE_OVERLAP * width, 1), step * width):
        passage = codes[start:start + size * width]
        yield passage.decode("latin-1") if width == 1 else _pairs(passage)


def readable(contents: list[bytes], cmaps: list[tuple[int | bytes, dict[int, str]]], budget: list[int]):
    if len(cmaps) > MAX_CMAPS:
        raise TooMuchText()
    for width, table in cmaps:
        longest = max(map(len, table.values())) or 1
        for codes in contents:
            for passage in _passages(codes, width, longest, budget):
                text = passage.translate(table)
                spend(budget, max(len(passage), len(text)))
                yield text
                if not text.isascii():
                    normalized = unicodedata.normalize("NFKC", text)
                    spend(budget, max(len(normalized) - len(text), 0))
                    yield normalized
