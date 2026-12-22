import re
import unicodedata

HEX = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>")
CODESPACE = re.compile(rb"begincodespacerange(.*?)endcodespacerange", re.S)
CHARACTERS = re.compile(rb"beginbfchar(.*?)endbfchar", re.S)
RANGES = re.compile(rb"beginbfrange(.*?)endbfrange", re.S)
RANGE = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>\s*<([0-9A-Fa-f \t\r\n]++)>\s*(?:<([0-9A-Fa-f \t\r\n]++)>|\[([^\[\]]*+)\])")
SHOWN = re.compile(rb"\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*+\))*+\)|(?<!<)<[0-9A-Fa-f \t\r\n]++>(?!>)", re.S)
SHOWS_TEXT = re.compile(rb"(?:[)>\]]\s*(?:TJ|Tj)|[)>]\s*['\"])(?![A-Za-z])")
CMAP_MARK = b"begincmap"
MAX_CODE = 0xFFFF
MAX_CMAPS = 512
WORK_LIMIT = 256 * 1024 * 1024
MAX_MAPPED_CODES = 2_000_000


class TooMuchText(Exception):
    pass


def from_hex(value: bytes) -> bytes:
    digits = b"".join(value.split())
    try:
        return bytes.fromhex((digits + b"0" * (len(digits) % 2)).decode("ascii"))
    except ValueError:
        return b""


def _text(value: bytes) -> str:
    raw = from_hex(value)
    return raw.decode("utf-16-be", "ignore") if len(raw) > 1 else raw.decode("latin-1")


def _spend(budget: list[int], amount: int) -> None:
    budget[0] -= amount
    if budget[0] < 0:
        raise TooMuchText()


def _add_range(table: dict[int, str], first: int, last: int, start: bytes | None, listed: bytes | None, budget: list[int]) -> None:
    last = min(last, MAX_CODE)
    _spend(budget, max(last - first, 0) + 1)
    if listed is not None:
        for offset, match in enumerate(HEX.finditer(listed)):
            if first + offset > last:
                return
            table[first + offset] = _text(match.group(1))
        return
    text = _text(start or b"")
    if not text:
        return
    prefix, base = text[:-1], ord(text[-1])
    for code in range(first, last + 1):
        point = base + code - first
        if point > 0x10FFFF:
            return
        table[code] = prefix + chr(point)


def parse_cmap(value: bytes, budget: list[int]) -> tuple[int, dict[int, str]] | None:
    if CMAP_MARK not in value:
        return None
    widths = {len(from_hex(match.group(1))) for block in CODESPACE.finditer(value) for match in HEX.finditer(block.group(1))}
    table: dict[int, str] = {}
    sources = set()
    for block in CHARACTERS.finditer(value):
        pairs = [match.group(1) for match in HEX.finditer(block.group(1))]
        _spend(budget, len(pairs))
        for source, target in zip(pairs[::2], pairs[1::2]):
            code = from_hex(source)
            sources.add(len(code))
            table[int.from_bytes(code)] = _text(target)
    for block in RANGES.finditer(value):
        for match in RANGE.finditer(block.group(1)):
            first, last = from_hex(match.group(1)), from_hex(match.group(2))
            sources.add(len(first))
            _add_range(table, int.from_bytes(first), int.from_bytes(last), match.group(3), match.group(4), budget)
    if not table:
        return None
    width = 1 if (widths or sources) == {1} else 2
    return width, table


def shown_codes(content: bytes, literal) -> bytes:
    if not SHOWS_TEXT.search(content):
        return b""
    pieces = []
    for match in SHOWN.finditer(content):
        item = match.group(0)
        pieces.append(literal(item[1:-1]) if item.startswith(b"(") else from_hex(item[1:-1]))
    return b"".join(pieces)


def _decode(codes: bytes, width: int, table: dict[int, str]) -> str:
    if width == 1:
        return codes.decode("latin-1").translate(table)
    even = codes[:len(codes) - len(codes) % 2]
    return even.decode("utf-16-be", "surrogatepass").translate(table)


def readable(contents: list[bytes], cmaps: list[tuple[int, dict[int, str]]]):
    distinct = []
    seen = set()
    for width, table in cmaps:
        mark = (width, tuple(sorted(table.items())))
        if mark not in seen:
            seen.add(mark)
            distinct.append((width, table))
    if len(distinct) > MAX_CMAPS:
        raise TooMuchText()
    if sum(map(len, contents)) * len(distinct) > WORK_LIMIT:
        raise TooMuchText()
    for codes in contents:
        for width, table in distinct:
            text = _decode(codes, width, table)
            yield text
            if not text.isascii():
                yield unicodedata.normalize("NFKC", text)
