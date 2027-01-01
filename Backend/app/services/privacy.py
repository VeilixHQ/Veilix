import base64
import binascii
import bz2
import codecs
import hashlib
import html as html_lib
import io
import logging
import re
import string
import tarfile
import threading
import time
import zipfile
import zlib
from contextlib import contextmanager, nullcontext
from contextvars import ContextVar
from email import message_from_bytes, policy as email_policy
from itertools import islice
from urllib.parse import quote, unquote, unquote_to_bytes

import idna

from app.services import mime_service, pdf_text

logger = logging.getLogger("veilix.privacy")

TEXT_TYPES = ("application/ics", "application/json", "application/xml", "message/rfc822")
TEXT_EXTENSIONS = (".ics", ".ifb", ".vcf", ".vcs", ".eml", ".txt", ".csv", ".htm", ".html", ".md", ".xml", ".json")
CALENDAR_EXTENSIONS = (".ics", ".ifb", ".vcs")
OFFICE_EXTENSIONS = (".docx", ".docm", ".dotx", ".xlsx", ".xlsm", ".pptx", ".pptm", ".odt", ".ods", ".odp", ".odg")
OFFICE_PARTS = (".xml", ".rels", ".vml")
HTML_AT_ENTITIES = ("&#64;", "&#x40;", "&commat;")
MAX_FILENAME_LENGTH = 200
MAX_INSPECTED_BYTES = 64 * 1024 * 1024
MAX_MESSAGE_INSPECTED_BYTES = 128 * 1024 * 1024
MAX_PDF_STREAMS = 20000
MAX_DEPTH = 2
PDF_HEADER_WINDOW = 1024
ZIP_END_MAGIC = b"PK\x05\x06"
ZIP_END_WINDOW = 65557
MAX_ARCHIVE_ENTRIES = 2000
ZIP_ENTRY_MAGIC = b"PK\x01\x02"
ZIP_END_BYTES = 22
ZIP64_LOCATOR_MAGIC = b"PK\x06\x07"
ZIP64_LOCATOR_BYTES = 20
ZIP64_END_MAGIC = b"PK\x06\x06"
ZIP64_END_BYTES = 56
MARKUP_WINDOW = 4 * 1024 * 1024
MARKUP_OVERLAP = 64 * 1024
MAX_MIME_LINES = 1_000_000
MAX_MESSAGE_WORK = 80_000_000
TAG_WORK = 4
EQUAL_WORK = 2
ESCAPE_WORK = 6
TAGS_AT_ONCE = 200_000
ENTITY_WORK = 12
RARE_ENTITY_WORK = 40
ENTITY_DIGITS = 16
SOFT_BREAK_WORK = 2
LINE_WORK = 24
WORD_WORK = 20
MAX_HEADER_BYTES = 1024 * 1024
PERCENT_WORK = 4
HEADER_WORK = 60
MEMBER_WORK = 70
PNG_TEXT_WORK = 250
SUBADDRESS_WORK = 10
ENTRY_WORK = 220
PART_WORK = 500
MESSAGE_WORK = 700
FIELD_WORK = 40
LONG_FIELD_WORK = 60
LONG_FIELD_BYTES = 120
SPECIAL_WORK = 560
ORDINARY_SPECIALS = 4
RUN_WORK = 8
SHORT_RUN_WORK = 2
TAR_ENTRY_WORK = 400
LIGHT_INSPECTED_BYTES = 2 * 1024 * 1024
LIGHT_MAPPED_CODES = 50_000
LIGHT_INSPECTIONS = threading.BoundedSemaphore(8)
HEAVY_INSPECTIONS = 2
HEAVY_INSPECTIONS_PER_OWNER = 1
HEAVY_MEMORY_BYTES = 170 * 1024 * 1024
LIGHT_MEMORY_BYTES = 45 * 1024 * 1024
MEMORY: ContextVar = ContextVar("inspection_memory", default=None)
INSPECTION_WAIT_SECONDS = 45
CARD_TYPES = ("text/vcard", "text/x-vcard", "text/directory")
CARD_EXTENSIONS = (".vcf",)
COMMENT_WORK = 6
CODE_WORK = 12
PARAMETER_FIELDS = ("content-type", "content-disposition")
RTF_MAGIC = b"{\\rtf"
UNFOLD_WINDOW = 1024 * 1024
UNFOLD_OVERLAP = 4096
SPACING_WINDOW = 1024 * 1024
REPLACED_WORK = 20
MAX_REWRITTEN_LETTERS = 28 * 1024 * 1024
ZIP_MAGIC = b"PK\x03\x04"
PDF_MAGIC = b"%PDF"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
COMPRESSED_FORMATS = (
    (b"\x1f\x8b", lambda: zlib.decompressobj(wbits=31), 8),
    (b"BZh", bz2.BZ2Decompressor, 10),
)
INFLATE_WINDOW = 65536
INFLATE_STEP = 1024 * 1024
INFLATE_FIRST_STEP = 4096
CONTAINER_MAGICS = (ZIP_MAGIC, PDF_MAGIC, *(magic for magic, _, _ in COMPRESSED_FORMATS))
SHORT_DECODED_BYTES = 256
ENCODED_RUN_COST = 256
TEXT_ENCODED_BYTES = 1024 * 1024
REVEALS = "reveals"
UNVERIFIABLE = "unverifiable"
SIGNATURE = "signature"
AT_FORMS = ("@", "%40", "=40", *HTML_AT_ENTITIES)
SUBADDRESS_LETTER = r"[^\s@%=&<>\"'()\[\],;:]"
SUBADDRESS_LENGTH = 64
SUBADDRESS_TAG = rf"(?:(?:\+|%2[bB]){SUBADDRESS_LETTER}{{0,{SUBADDRESS_LENGTH}}}+)?"
TAG_WINDOW = 4 * 1024 * 1024
WIDE_ENCODINGS = ("utf-16-le", "utf-16-be", "utf-32-le", "utf-32-be")
ACTION_TOKEN = r"(?:off|block)\.[0-9]{1,12}\.(?:-|[0-9a-f]{32})\.(?:e[0-9]{1,9}\.)?[0-9]{1,12}\.[0-9a-f]{32}"
ACTION_TOKEN_SHORTEST = 42
HTML_EXTENSIONS = (".htm", ".html", ".xhtml")
SNIFF_BYTES = 1024
SIGNATURE_TYPES = ("application/pgp-signature", "application/pkcs7-signature", "application/x-pkcs7-signature")
SIGNATURE_EXTENSIONS = (".p7s",)
SIGNATURE_START = "-----BEGIN PGP SIGNATURE-----"
SIGNATURE_END = "-----END PGP SIGNATURE-----"
SIGNED_HEADER = "-----BEGIN PGP SIGNED MESSAGE-----"
ARMORED_SIGNATURES = (SIGNATURE_START.encode(), SIGNED_HEADER.encode())
LZMA_ALONE_PROPERTIES = 0x5D
LZMA_UNKNOWN_SIZE = (1 << 64) - 1
LZMA_MAX_DECLARED_SIZE = 1 << 40
OPAQUE_MAGICS = (
    b"\xfd7zXZ\x00",
    b"7z\xbc\xaf\x27\x1c",
    b"Rar!\x1a\x07",
    b"\x28\xb5\x2f\xfd",
    b"\x04\x22\x4d\x18",
    b"LZIP",
    b"MSCF\x00\x00\x00\x00",
)
ZSTD_SKIPPABLE = b"\x2a\x4d\x18"
DER_SEQUENCE = 0x30
PKCS12_VERSION = b"\x02\x01\x03"
CMS_OPAQUE_TYPES = (
    b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x03",
    b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x06",
)
PKCS7_DATA = b"\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x01"
DER_HEADER_BYTES = 32
PGP_PKESK = 1
PGP_SKESK = 3
PGP_COMPRESSED = 8
PGP_PUBLIC_KEY_ALGORITHMS = (1, 2, 3, 16, 18, 22, 25, 26, 27, 28)
PGP_SYMMETRIC_ALGORITHMS = range(1, 14)
PGP_S2K_TYPES = (0, 1, 3, 4)
PGP_AEAD_MODES = (1, 2, 3)
PGP_FINGERPRINT_FIELDS = (0, 21, 33)
PGP_KEY_VERSIONS = (4, 6)
UNIX_COMPRESS_MAGIC = b"\x1f\x9d"
ZLIB_PROBE_BYTES = 4096
ZLIB_PROBE_OUTPUT = 1024
TAR_MAGIC_OFFSET = 257
TAR_MAGIC = b"ustar"
_FOLDING = re.compile(rb"\r?\n[ \t]")
_HARD_FOLDING = re.compile(rb"(=[ \t]*+\r*+\n[ \t])|(?<!\r)\r*+\n[ \t]")
_FOLDING_START = re.compile(rb"[ \t]*+[\r\n]*+[ \t]?")
_LINE_ENDS = dict.fromkeys(map(ord, "\r\v\f\x1c\x1d\x1e\x85\u2028\u2029"), "\n")
_ANY_FOLDING = re.compile(rb"[\r\n](?<![\r\n]{2})[\r\n]*+[ \t]")
_SOFT_BREAK = re.compile(rb"=[ \t]*+(?:\r\n|\n|\r)(?:[ \t](?=[^\r\n]))?")
_QP_CODE = re.compile(rb"=(?:[2-7][0-9A-Fa-f])")
_RTF_CODE = re.compile(rb"\\'(?=[0-9A-Fa-f]{2})")
_RTF_LETTER = re.compile(rb"\\u(-?[0-9]{1,7}) ?")
_RTF_REPLACED_LETTER = re.compile(rb"\\u(-?[0-9]{1,7}) ?(?:\\'[0-9A-Fa-f]{2}|[^\\{}])?")
_RTF_CONTROL = re.compile(rb"\\([\\{}])|\\[A-Za-z]++(?:-?[0-9]++)? ?|\\[^A-Za-z]|[{}]", re.S)
_CODED_LETTER = re.compile(rb"\\(?:u([0-9A-Fa-f]{4})|x([0-9A-Fa-f]{2})|u\{([0-9A-Fa-f]{1,6})\}|U([0-9A-Fa-f]{8}))")
_STRICT_MARK = re.compile(r'\\.|[()"]', re.S)
_LOOSE_MARK = re.compile(r"[()]")
_FIELD_END = rb"(?:\r\n|\r|\n|\Z)"
_HEAD = re.compile(rb"[\r\n]*+(?:From [^\r\n]*+(?:\r\n|\r|\n))?((?:[!-9;-~]++[ \t]*+:[^\r\n]*+%s(?:[ \t][^\r\n]*+%s)*+)++)" % (_FIELD_END, _FIELD_END))
_HEAD_START = re.compile(rb"[\r\n]*+(From )?")
_KNOWN_FIELD = re.compile(
    rb"(?i)(?<![^\r\n])(?:from|to|cc|bcc|subject|date|sender|reply-to|message-id|in-reply-to|references|received|return-path|delivered-to"
    rb"|mime-version|resent-[a-z-]++|content-[a-z-]++)[ \t]*+:"
)
_MIME_FIELD = re.compile(rb"(?i)(?<![^\r\n])content-type:")
_SPACED_NAME = re.compile(rb"(?<![^\r\n])([!-9;-~]++)[ \t]++:")
_HEADER_FILLING = re.compile(r"[\s\"\\]++")
_BLOCK_END = re.compile(r"(?i)<br\s*+/?>|</(p|div|li|tr|h[1-6]|blockquote)>")
_TAG = (
    rb"<!--.*?-->"
    rb"|<(?!!--)(?:[^>=]++|=(?:[ \t\r\n\f]*+(?:\"[^\"]*+\"|'[^']*+')|(?![ \t\r\n\f]*+[\"'])))*+>"
)
_TAGS = re.compile(_TAG, re.S)
_TAGGED = re.compile(rb"(?:[^<]++|%s){1,%d}+" % (_TAG, TAGS_AT_ONCE), re.S)
_CHARREF = re.compile(r"&(?:#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)")
_OPEN_CHARREF = re.compile(r"&(?:#(?:[0-9]*+|[xX][0-9a-fA-F]*+)|[^\t\n\f <&#;]{0,32})")
_CHARREF_ZEROS = re.compile(r"&#(?:([xX])0++(?=[0-9a-fA-F])|0++(?=[0-9]))")
_CHARREF_HUGE = re.compile(r"&#(?:[xX][0-9a-fA-F]{9,}+|[0-9]{9,}+);?")
_INVISIBLE_LETTERS = "\u00ad\u034f\u180e\u200b\u200c\u200d\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2060\u2061\u2062\u2063\u2064\u2066\u2067\u2068\u2069\ufeff"
_INVISIBLE = dict.fromkeys(map(ord, _INVISIBLE_LETTERS))
_INVISIBLES = re.compile(f"[{_INVISIBLE_LETTERS}]++")
_LINK_RUN = re.compile(r"[^\s<>\"]++")
_RUN_END = re.compile(r"[\s<>\"]")
_DASHED_ESCAPE = re.compile(r"-([0-9A-Fa-f]{2})")
_DASHED_ESCAPE_BYTES = re.compile(rb"-([0-9A-Fa-f]{2})")
_ESCAPE_BYTES = re.compile(rb"[%-][0-9A-Fa-f]{2}")
GATEWAY = "urldefense"
_DISGUISED = re.compile(f"%[0-9A-Fa-f]{{2}}|(?i:{GATEWAY})|[{_INVISIBLE_LETTERS}]")
DECODE_WINDOW = 1024 * 1024
DISGUISE_WINDOW = 64 * 1024
REMOVED_LINK = "[lien retiré]"
MAX_ENCODED_LAYERS = 6
_LONG_CHARREF = re.compile(r"&#([xX]?)(0*+)([0-9a-fA-F]*+)")
_HUGE_HEADER = re.compile(rb"(?m)^[!-9;-~]++:[^\r\n]{%d}" % MAX_HEADER_BYTES)
_FOLDS = re.compile(r"[\r\n]++[ \t]*+")
_ENCODED_WORD = re.compile(r"=\?([A-Za-z0-9_.:-]{1,40}+)(?:\*[A-Za-z0-9-]{0,40}+)?\?([bBqQ])\?([^?\s]*+)\?=")
_BETWEEN_WORDS = re.compile(r"(?<=\?=)[ \t]++(?==\?)")
_PDF_HEX = re.compile(rb"<([0-9A-Fa-f \t\r\n]++)>")
_PDF_ARRAY = re.compile(rb"\[([^\[\]]*+)\]")
_PDF_LITERAL = re.compile(rb"\(((?:[^()\\]|\\.)++)\)?", re.S)
_PDF_ESCAPE = re.compile(rb"((?:\\[^0-7]){1,4096}+)|((?:\\[0-7]{1,3}){1,4096}+)", re.S)
_PDF_OCTAL = {f"{code:0{digits}o}".encode(): code & 0xFF for digits in (1, 2, 3) for code in range(8 ** digits)}
_PDF_ESCAPES = bytes.maketrans(b"nrtbf", b"\n\r\t\b\f")
_PGP_ARMORED_MESSAGE = re.compile(rb"(?im)(?:^|\\n|<br\s*/?>|[\"'])[ \t>]*-----begin pgp message-----[ \t]*(?:\r?$|\\r|\\n|<br)")
_ENCODED_BREAK = rb"(?:[ \t]*+(?:\r\n|\r|\n|\\r\\n|\\n|\\r|<[bB][rR]\s*+/?>)++[ \t>|]*+)"
_ENCODED_RUN = re.compile(rb"[A-Za-z0-9+/_-]{16,}+=*+(?:" + _ENCODED_BREAK + rb"[A-Za-z0-9+/_-]++=*+)*+")
_QUOTED_VALUE = re.compile(rb'"[^"\\]*+"')
_FIELD_SPECIAL = re.compile(rb"[().;,<>@\[\]\\]")
_PNG_TEXT = re.compile(rb"zTXt|iTXt|iCCP")
_ENCODED_TAGS = tuple(b"<" + name + end for name in (b"br", b"bR", b"Br", b"BR") for end in (b">", b"/>"))
_URL_SAFE_ALPHABET = bytes.maketrans(b"-_", b"+/")
_SEPARATOR_BYTES = b"\r\n \t|\f\v"
_ACTION_LINK = re.compile(rf"(?:/action(?:#|%23)t(?:=|%3d))?{ACTION_TOKEN}", re.I)
_ACTION_LINK_BYTES = re.compile(_ACTION_LINK.pattern.encode("ascii"), re.I)
_WIDE_ACTION_STARTS = tuple(start.encode(encoding) for start in ("off.", "block.") for encoding in WIDE_ENCODINGS)


class Busy(Exception):
    pass


class BodyTooLarge(Exception):
    pass


def _found_in_layers(value, decode, found) -> bool:
    for _ in range(MAX_ENCODED_LAYERS):
        decoded = decode(value)
        if decoded == value:
            return False
        if found(decoded):
            return True
        value = decoded
    return decode(value) != value


def _by_windows(value: bytes, decode) -> bytes:
    output = io.BytesIO()
    start = 0
    while start < len(value):
        end = start + DECODE_WINDOW
        for cut in (_ESCAPE_BYTES.match(value, end - 2), _ESCAPE_BYTES.match(value, end - 1)):
            if cut:
                end = cut.end()
                break
        output.write(decode(value[start:end]))
        start = end
    return output.getvalue()


def _unquoted_bytes(value: bytes) -> bytes:
    return _by_windows(value, unquote_to_bytes)


def _undashed_bytes(value: bytes) -> bytes:
    return _by_windows(value, lambda part: _DASHED_ESCAPE_BYTES.sub(rb"%\1", part))


def _runs(value: str):
    start = 0
    while start < len(value):
        cut = _RUN_END.search(value, start + DISGUISE_WINDOW)
        end = cut.end() if cut else len(value)
        yield value[start:end]
        start = end


def _substituted(pattern: re.Pattern, replacement, value, limit: int | None = None):
    output = io.StringIO(newline="") if isinstance(value, str) else io.BytesIO()
    position = 0
    for match in pattern.finditer(value):
        output.write(value[position:match.start()])
        output.write(replacement(match))
        position = match.end()
        if limit is not None and output.tell() > limit:
            raise _TooLarge()
    if not position:
        return value
    output.write(value[position:])
    return output.getvalue()


def _rewritten_body(pattern: re.Pattern, replacement, value: str) -> str:
    try:
        return _substituted(pattern, replacement, value, MAX_REWRITTEN_LETTERS)
    except _TooLarge:
        raise BodyTooLarge() from None


def _without_folding(value: bytes, folding: re.Pattern = _FOLDING, kept: bytes = b"") -> bytes:
    parts = []
    position = 0
    while position < len(value):
        end = _FOLDING_START.match(value, min(position + UNFOLD_WINDOW, len(value))).end()
        parts.append(folding.sub(kept, value[position:end]))
        position = end
    return b"".join(parts)


def _spaced(value: str) -> str:
    output = io.StringIO(newline="")
    position = 0
    started = spaced = False
    while position < len(value):
        end = position + SPACING_WINDOW
        end += value[end - 1:end + 1] == "\r\n"
        window = value[position:end].replace("\r\n", "\n").translate(_LINE_ENDS)
        lines = [" ".join(line.split()) for line in window.split("\n")]
        if started and lines[0] and (spaced or window[0].isspace()):
            output.write(" ")
        output.write("\n".join(lines))
        started = bool(lines[-1]) or (started and len(lines) == 1)
        spaced = window[-1].isspace() or (spaced and not lines[-1])
        position = end
    return output.getvalue().strip()


class _HeavyGate:
    def __init__(self) -> None:
        self._changed = threading.Condition()
        self._running: list = []

    def _free(self, owner) -> bool:
        return len(self._running) < HEAVY_INSPECTIONS and (owner is None or self._running.count(owner) < HEAVY_INSPECTIONS_PER_OWNER)

    def enter(self, owner) -> None:
        deadline = time.monotonic() + INSPECTION_WAIT_SECONDS
        with self._changed:
            if not self._free(owner):
                with _idle():
                    self._wait(owner, deadline)
            self._running.append(owner)

    def _wait(self, owner, deadline: float) -> None:
        while not self._free(owner):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise Busy()
            self._changed.wait(remaining)

    def leave(self, owner) -> None:
        with self._changed:
            self._running.remove(owner)
            self._changed.notify_all()


def _idle():
    lender = MEMORY.get()
    return nullcontext() if lender is None else lender.idle()


@contextmanager
def _light_inspection():
    if not LIGHT_INSPECTIONS.acquire(blocking=False):
        with _idle():
            if not LIGHT_INSPECTIONS.acquire(timeout=INSPECTION_WAIT_SECONDS):
                raise Busy()
    try:
        yield
    finally:
        LIGHT_INSPECTIONS.release()


HEAVY = _HeavyGate()


@contextmanager
def _memory(size: int):
    lender = MEMORY.get()
    if lender is None:
        yield
        return
    if not lender.borrow(size, INSPECTION_WAIT_SECONDS):
        raise Busy()
    try:
        yield
    finally:
        lender.give_back(size)


class _TooLarge(Exception):
    pass


class _Reveals(Exception):
    pass


class _Opaque(Exception):
    pass


def _der_length(value: bytes, position: int) -> int | None:
    if position >= len(value):
        return None
    first = value[position]
    if first <= 0x80:
        return position + 1
    count = first & 0x7F
    return position + 1 + count if 0 < count <= 4 else None


def _encrypted_der(value: bytes) -> bool:
    if not value or value[0] != DER_SEQUENCE:
        return False
    body = _der_length(value, 1)
    if body is None:
        return False
    head = value[body:body + DER_HEADER_BYTES]
    if head.startswith(PKCS12_VERSION) and PKCS7_DATA in head:
        return True
    return head.startswith(CMS_OPAQUE_TYPES)


def _pgp_header(value: bytes) -> tuple[int, int, int | None] | None:
    first = value[0]
    if first & 0x40:
        tag = first & 0x3F
        octet = value[1]
        if octet < 192:
            return tag, 2, octet
        if octet < 224:
            return tag, 3, ((octet - 192) << 8) + value[2] + 192
        if octet == 255:
            return tag, 6, int.from_bytes(value[2:6], "big")
        return (tag, 2, None) if tag == PGP_COMPRESSED else None
    tag = (first >> 2) & 0x0F
    kind = first & 0x03
    if kind == 3:
        return tag, 1, None
    size = 1 << kind
    return tag, 1 + size, int.from_bytes(value[1:1 + size], "big")


def _pgp_session_key(tag: int, body: bytes) -> bool:
    if len(body) < 12:
        return False
    version = body[0]
    if tag == PGP_PKESK:
        if version == 3:
            return body[9] in PGP_PUBLIC_KEY_ALGORITHMS
        return version == 6 and body[1] in PGP_FINGERPRINT_FIELDS and (body[1] == 0 or body[2] in PGP_KEY_VERSIONS)
    if version == 4:
        return body[1] in PGP_SYMMETRIC_ALGORITHMS and body[2] in PGP_S2K_TYPES
    if version == 5:
        return body[1] in PGP_SYMMETRIC_ALGORITHMS and body[2] in PGP_AEAD_MODES
    return version == 6 and body[2] in PGP_SYMMETRIC_ALGORITHMS and body[3] in PGP_AEAD_MODES


def _pgp_compressed(body: bytes) -> bool:
    algorithm, data = body[:1], body[1:]
    if algorithm == b"\x01":
        return _inflates(data, -15)
    if algorithm == b"\x02":
        return _zlib_stream(data)
    return algorithm == b"\x03" and data.startswith(b"BZh")


def _pgp_opaque(value: bytes) -> bool:
    if len(value) < 3 or not value[0] & 0x80:
        return False
    header = _pgp_header(value)
    if header is None:
        return False
    tag, start, length = header
    if length is not None and not 0 < length <= len(value) - start:
        return False
    body = value[start:]
    if tag in (PGP_PKESK, PGP_SKESK):
        return _pgp_session_key(tag, body)
    return tag == PGP_COMPRESSED and _pgp_compressed(body)


def _inflates(value: bytes, wbits: int) -> bool:
    try:
        zlib.decompressobj(wbits=wbits).decompress(value[:ZLIB_PROBE_BYTES], ZLIB_PROBE_OUTPUT)
    except zlib.error:
        return False
    return True


def _zlib_stream(value: bytes) -> bool:
    if len(value) < 3 or value[0] & 0x0F != 8 or value[0] >> 4 > 7 or ((value[0] << 8) | value[1]) % 31:
        return False
    return _inflates(value, 15)


def _opaque(value: bytes, whole: bool) -> bool:
    if value.startswith(OPAQUE_MAGICS) or (value[:1] and value[0] & 0xF0 == 0x50 and value[1:4] == ZSTD_SKIPPABLE):
        return True
    if whole and _lzma_alone(value):
        return True
    if _PGP_ARMORED_MESSAGE.search(value[:65536]) or _encrypted_der(value):
        return True
    return whole and (value.startswith(UNIX_COMPRESS_MAGIC) or _pgp_opaque(value) or _zlib_stream(value))


def _variants(address: str) -> list[str]:
    encoded = quote(address, safe="")
    entities = [address.replace("@", entity) for entity in HTML_AT_ENTITIES]
    return list(dict.fromkeys((address, encoded, address.replace("@", "=40"), *entities)))


def _subaddress(address: str) -> str | None:
    local, at, domain = address.rpartition("@")
    base = local.split("+", 1)[0]
    if not at or not base or not domain:
        return None
    separators = "|".join(re.escape(form) for form in AT_FORMS)
    return re.escape(base) + SUBADDRESS_TAG + f"(?:{separators})" + re.escape(domain)


class _TaggedAddress:
    def __init__(self, addresses: list[str], as_bytes: bool):
        def reverse(value: str):
            return re.escape(value.encode("utf-8")[::-1] if as_bytes else value[::-1])

        def plain(value: str):
            return value.encode("ascii") if as_bytes else value

        patterns = []
        self._reach = 0
        separators = plain("|").join(reverse(form) for form in AT_FORMS)
        tag = plain(rf"(?:{SUBADDRESS_LETTER}{{0,{SUBADDRESS_LENGTH}}}?(?:\+|b2%))?")
        for address in addresses:
            local, at, domain = address.rpartition("@")
            base = local.split("+", 1)[0]
            if at and base and domain:
                patterns.append(reverse(domain) + plain("(?:") + separators + plain(")") + tag + reverse(base))
                self._reach = max(self._reach, 4 * len(address) + SUBADDRESS_LENGTH + 16)
        self._pattern = re.compile(plain("|").join(patterns)) if patterns else None

    def found(self, lowered) -> bool:
        if self._pattern is None:
            return False
        return any(self._pattern.search(lowered[start:start + TAG_WINDOW + self._reach][::-1]) for start in range(0, len(lowered), TAG_WINDOW))


def _address_forms(address: str) -> list[str]:
    local, at, domain = address.rpartition("@")
    forms = [address]
    if not at:
        return forms
    for converted in (_idna_ascii(domain), _idna_unicode(domain), _idna_legacy(domain)):
        if converted and converted != domain and f"{local}@{converted}" not in forms:
            forms.append(f"{local}@{converted}")
    return forms


def _idna_legacy(domain: str) -> str | None:
    try:
        return domain.encode("idna").decode("ascii").lower()
    except UnicodeError:
        return None


def _idna_ascii(domain: str) -> str | None:
    try:
        return idna.encode(domain, uts46=True).decode("ascii").lower()
    except (idna.IDNAError, UnicodeError):
        return None


def _idna_unicode(domain: str) -> str | None:
    if "xn--" not in domain:
        return None
    try:
        return idna.decode(domain).lower()
    except (idna.IDNAError, UnicodeError):
        return None


def _container(value: bytes) -> bool:
    if value.startswith((ZIP_MAGIC, *(magic for magic, _, _ in COMPRESSED_FORMATS))) or PDF_MAGIC in value[:PDF_HEADER_WINDOW]:
        return True
    if value[TAR_MAGIC_OFFSET:TAR_MAGIC_OFFSET + len(TAR_MAGIC)] == TAR_MAGIC:
        return True
    return _mime_head(value) or _prefixed_zip(value)


def _without_comments(value: str, marks: re.Pattern) -> str:
    if "(" not in value or ")" not in value:
        return value
    kept: list[str] = []
    opened: list[int] = []
    quoted = False
    position = 0
    for match in marks.finditer(value):
        mark = match.group()
        kept.append(value[position:match.start()])
        position = match.end()
        if mark == ")" and opened:
            del kept[opened.pop():]
            continue
        if mark == "(" and not quoted:
            opened.append(len(kept))
        elif mark == '"' and not opened:
            quoted = not quoted
        kept.append(mark)
    kept.append(value[position:])
    return "".join(kept)


def _comment_marks(value: str) -> int:
    return value.count("(") + value.count(")") + value.count('"') + value.count("\\") if "(" in value else 0


def _header_views(value: str) -> tuple[str, ...]:
    joined = _BETWEEN_WORDS.sub("", _FOLDS.sub(" ", str(value)))
    plain = _ENCODED_WORD.sub(_header_word, joined)
    bare = [_without_comments(plain, marks) for marks in (_STRICT_MARK, _LOOSE_MARK)]
    if plain != joined:
        bare += [_ENCODED_WORD.sub(_header_word, _without_comments(joined, marks)) for marks in (_STRICT_MARK, _LOOSE_MARK)]
    return tuple(dict.fromkeys((plain, *(_HEADER_FILLING.sub("", view) for view in (plain, *bare)))))


def _message_head(value: bytes) -> tuple[bytes, bytes] | None:
    opening = _HEAD_START.match(value)
    if opening.group(1) is None:
        line = value.find(b"\n", opening.end())
        if value.find(b":", opening.end(), len(value) if line < 0 else line) < 0:
            return None
    found = _HEAD.match(value)
    if found is None or _KNOWN_FIELD.search(value, *found.span(1)) is None:
        return None
    start, end = found.span(1)
    if end - start > mime_service.MAX_HEAD_BYTES:
        raise _TooLarge()
    fields = _SPACED_NAME.sub(rb"\1:", value[start:end])
    return fields, value if not start and len(fields) == end else fields + value[end:]


def _is_rtf(value: bytes) -> bool:
    return value[:SNIFF_BYTES].lstrip().startswith(RTF_MAGIC)


def _rtf_letter(match: re.Match) -> bytes:
    letter = chr(int(match.group(1)) % 65536)
    return b"=3D" if letter == "=" else letter.encode("utf-8", "replace")


def _rtf_text(value: bytes, replaced: bool) -> bytes:
    text = value.translate(None, b"\r\n").replace(b"=", b"=3D")
    if b"\\u" in text:
        text = (_RTF_REPLACED_LETTER if replaced else _RTF_LETTER).sub(_rtf_letter, text)
    return binascii.a2b_qp(_RTF_CONTROL.sub(rb"\1", _RTF_CODE.sub(b"=", text)))


def _coded_letter(match: re.Match) -> bytes:
    code = int(match.group(match.lastindex), 16)
    return chr(code).encode("utf-8", "replace") if code < 0x110000 else b""


def _unfolded(value: bytes):
    rtf = _is_rtf(value)
    bare = rtf and b"\\uc0" in value
    for start in range(0, len(value), UNFOLD_WINDOW):
        window = value[max(0, start - UNFOLD_OVERLAP):start + UNFOLD_WINDOW]
        text = window.replace(b"\x00", b"") if b"\x00" in window[:4096] else window
        if _ANY_FOLDING.search(text):
            yield _ANY_FOLDING.sub(b"", text)
        if b"=" in text and (_SOFT_BREAK.search(text) or _QP_CODE.search(text)):
            yield binascii.a2b_qp(_ANY_FOLDING.sub(b"", _SOFT_BREAK.sub(b"", text)))
        if rtf:
            yield _rtf_text(text, True)
            if bare:
                yield _rtf_text(text, False)
            continue
        if b"\\" not in text:
            continue
        if b"\\'" in text and _RTF_CODE.search(text):
            yield binascii.a2b_qp(_RTF_CODE.sub(b"=", _ANY_FOLDING.sub(b"", text).replace(b"=", b"=3D")))
        if _CODED_LETTER.search(text):
            yield _CODED_LETTER.sub(_coded_letter, text)


def _header_word(match: re.Match) -> str:
    charset, kind, content = match.group(1), match.group(2).lower(), match.group(3)
    try:
        raw = _decoded(content.encode("ascii")) if kind == "b" else binascii.a2b_qp(content.encode("ascii"), header=True)
        return raw.decode("latin-1" if mime_service.slow_charset(charset) else charset, "replace")
    except (LookupError, ValueError):
        return match.group(0)


def _mime_head(value: bytes) -> bool:
    head = value[:65536].lower()
    return b"\ncontent-type:" in head or head.startswith(b"content-type:")


def _prefixed_zip(value: bytes) -> bool:
    return value.rfind(ZIP_END_MAGIC, max(0, len(value) - ZIP_END_WINDOW)) >= 0 and ZIP_MAGIC in value


def _lzma_alone(value: bytes) -> bool:
    if len(value) < 13 or value[0] != LZMA_ALONE_PROPERTIES:
        return False
    dictionary = int.from_bytes(value[1:5], "little")
    size = int.from_bytes(value[5:13], "little")
    plausible = any(dictionary in (1 << bits, 3 << (bits - 1)) for bits in range(12, 31))
    return plausible and (size == LZMA_UNKNOWN_SIZE or size < LZMA_MAX_DECLARED_SIZE)


def is_html(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind in ("text/html", "application/xhtml+xml") or (filename or "").lower().endswith(HTML_EXTENSIONS)


def is_signature(filename: str, content: bytes, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    if kind in SIGNATURE_TYPES or (filename or "").lower().endswith(SIGNATURE_EXTENSIONS):
        return True
    return content[:SNIFF_BYTES].lstrip().startswith(ARMORED_SIGNATURES)


def without_signatures(value: str) -> tuple[str, bool]:
    if not value or "-----BEGIN PGP SIGN" not in value:
        return value or "", False
    parts = []
    position = 0
    removed = False
    while True:
        start = value.find(SIGNATURE_START, position)
        if start < 0:
            break
        removed = True
        parts.append(value[position:start])
        end = value.find(SIGNATURE_END, start)
        position = len(value) if end < 0 else end + len(SIGNATURE_END)
    parts.append(value[position:])
    text = "".join(parts)
    header = text.find(SIGNED_HEADER)
    kept = []
    position = 0
    while header >= 0:
        removed = True
        kept.append(text[position:header])
        line_end = text.find("\n", header)
        cursor = len(text) if line_end < 0 else line_end + 1
        while text.startswith("Hash:", cursor):
            line_end = text.find("\n", cursor)
            cursor = len(text) if line_end < 0 else line_end + 1
        if text.startswith("\r\n", cursor):
            cursor += 2
        elif text.startswith("\n", cursor):
            cursor += 1
        position = cursor
        header = text.find(SIGNED_HEADER, position)
    kept.append(text[position:])
    return "".join(kept), removed


def is_text_like(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind.startswith("text/") or kind in TEXT_TYPES or (filename or "").lower().endswith(TEXT_EXTENSIONS)


def is_calendar(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind in ("text/calendar", "application/ics") or (filename or "").lower().endswith(CALENDAR_EXTENSIONS)


def is_card(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind in CARD_TYPES or (filename or "").lower().endswith(CARD_EXTENSIONS)


def is_office(filename: str, content: bytes) -> bool:
    return (filename or "").lower().endswith(OFFICE_EXTENSIONS) and content.startswith(ZIP_MAGIC)


def safe_filename(filename: str, fallback: str) -> str:
    name = re.sub(r"^[A-Za-z]:", "", re.split(r"[\\/]", filename or "")[-1])
    name = "".join(ch for ch in name if ch.isprintable()).strip().strip(".")
    return name[:MAX_FILENAME_LENGTH] or fallback


_TEXT_DECODERS = (
    (binascii.unhexlify, string.hexdigits.encode()),
    (lambda data: base64.b32decode(data, casefold=True), string.ascii_letters.encode() + b"234567="),
    (base64.b85decode, string.digits.encode() + string.ascii_letters.encode() + b"!#$%&()*+-;<=>?@^_`{|}~"),
    (lambda data: base64.a85decode(data, adobe=data.startswith(b"<~")), bytes(range(33, 118)) + b"z~"),
)


def _text_decoded(value: bytes, budget: list[int]) -> list[bytes]:
    compact = value.translate(None, b" \t\n\r\x0b\x0c")
    if len(compact) < 16 or len(compact) > TEXT_ENCODED_BYTES:
        return []
    found = []
    for decoder, alphabet in _TEXT_DECODERS:
        if compact.translate(None, alphabet):
            continue
        budget[0] -= len(compact)
        if budget[0] < 0:
            raise _TooLarge()
        try:
            found.append(decoder(compact))
        except (ValueError, binascii.Error):
            continue
    return found


def _directory_entries(value: bytes) -> int:
    end = len(value) - ZIP_END_BYTES
    if end < 0 or not value.startswith(ZIP_END_MAGIC, end) or value[-2:] != b"\x00\x00":
        end = value.rfind(ZIP_END_MAGIC, max(len(value) - ZIP_END_WINDOW, 0))
    if end < 0:
        return 0
    size = int.from_bytes(value[end + 12:end + 16], "little")
    if value.startswith(ZIP64_LOCATOR_MAGIC, max(end - ZIP64_LOCATOR_BYTES, 0)):
        end -= ZIP64_LOCATOR_BYTES + ZIP64_END_BYTES
        if end >= 0 and value.startswith(ZIP64_END_MAGIC, end):
            size = int.from_bytes(value[end + 40:end + 48], "little")
        else:
            size = len(value)
    return value.count(ZIP_ENTRY_MAGIC, max(end - size, 0), max(end, 0))


def _decoded(chunk: bytes) -> bytes:
    usable = len(chunk) - (len(chunk) % 4 == 1)
    try:
        return base64.b64decode(chunk[:usable] + b"=" * (-usable % 4))
    except ValueError:
        return b""


def _decoded_run(chunk) -> bytes:
    whole = len(chunk) - len(chunk) % 4
    head = binascii.a2b_base64(chunk[:whole])
    return head + _decoded(bytes(chunk[whole:])) if whole < len(chunk) else head


def _field_work(field: bytes) -> int:
    specials = len(_FIELD_SPECIAL.findall(_QUOTED_VALUE.sub(b"", field)))
    return len(field) * FIELD_WORK + max(0, len(field) - LONG_FIELD_BYTES) * LONG_FIELD_WORK + max(0, specials - ORDINARY_SPECIALS) * SPECIAL_WORK


def _shortest_run(shortest: int) -> int:
    return max(1, -(-shortest * 4 // 3))


def _joined_run(run: bytes) -> bytes:
    run = run.translate(_URL_SAFE_ALPHABET, _SEPARATOR_BYTES)
    if b"\\" in run:
        run = run.replace(b"\\r", b"").replace(b"\\n", b"")
    if b"<" in run:
        for tag in _ENCODED_TAGS:
            run = run.replace(tag, b"")
    return run.translate(None, b">") if b">" in run else run


def _run_chunks(run: bytes, shortest: int):
    for match in re.finditer(rb"(?<![^=])[^=]{%d,}+" % _shortest_run(shortest), run):
        yield match.group(0)


class _Characters(dict):
    def __init__(self, spend=None):
        self._spend = spend

    def __missing__(self, reference: str) -> str:
        if self._spend:
            self._spend(RARE_ENTITY_WORK)
        text = html_lib.unescape(reference)
        if len(self) < 4096:
            self[reference] = text
        return text


def _unescape(value: str, spend=None) -> str:
    if "&" not in value:
        return value
    if "&#" in value:
        value = _substituted(_CHARREF_ZEROS, lambda match: "&#" + (match.group(1) or ""), value)
        value = _substituted(_CHARREF_HUGE, lambda match: "\ufffd", value)
    known = _Characters(spend)
    return _substituted(_CHARREF, lambda match: known[match.group(0)], value)


def without_tags(value: str) -> str:
    return _without_tags(value.encode("utf-8", "surrogatepass")).decode("utf-8", "surrogatepass")


def _without_tags(value: bytes) -> bytes:
    parts = []
    position = 0
    while found := _TAGGED.match(value, position):
        parts.append(_TAGS.sub(b"", found.group(0)))
        position = found.end()
    parts.append(value[position:])
    return b"".join(parts)


def _shortened(reference: str) -> str:
    if len(reference) <= 2 * ENTITY_DIGITS or not reference.startswith("&#"):
        return reference
    base, zeros, digits = _LONG_CHARREF.match(reference).groups()
    return f"&#{base}{zeros[:1]}{digits[:ENTITY_DIGITS]}"


def _unescaped_windows(content: bytes, spend=None):
    decoder = codecs.getincrementaldecoder("utf-8")("replace")
    pending = ""
    for start in range(0, len(content), MARKUP_WINDOW):
        final = start + MARKUP_WINDOW >= len(content)
        text = pending + decoder.decode(content[start:start + MARKUP_WINDOW], final)
        last = -1 if final else text.rfind("&")
        end = last if last >= 0 and _OPEN_CHARREF.fullmatch(text, last) else len(text)
        pending = _shortened(text[end:])
        yield _unescape(text[:end], spend)


def shortened(text: str, letters: int) -> str:
    return text if len(text) <= letters else text[:letters].rstrip() + "\n[…]"


def html_to_text(value: str) -> str:
    return _spaced(_unescape(without_tags(_substituted(_BLOCK_END, lambda match: "\n", value or ""))))


def _pdf_literal(value: bytes) -> bytes:
    def replace(match: re.Match) -> bytes:
        letters, codes = match.groups()
        if letters:
            return letters[1::2].translate(_PDF_ESCAPES)
        return bytes(map(_PDF_OCTAL.__getitem__, codes[1:].split(b"\\")))

    return _PDF_ESCAPE.sub(replace, value)


def _pdf_hex(value: bytes) -> bytes:
    digits = value.translate(None, b" \t\n\r\x0b\x0c")
    try:
        return bytes.fromhex((digits + b"0" * (len(digits) % 2)).decode("ascii"))
    except ValueError:
        return b""


_PDF_ENCRYPT = re.compile(b"/" + b"".join(b"(?:%c|#(?i:%02x))" % (letter, letter) for letter in b"Encrypt") + rb"(?![A-Za-z0-9#])")
_UNREADABLE_ENTRY = (RuntimeError, NotImplementedError, zipfile.BadZipFile, zlib.error, EOFError, OSError, ValueError)


def _pdf_strings(value: bytes) -> bytes:
    found = bytearray()

    def keep(piece: bytes) -> None:
        if piece:
            found.extend(piece)
            found.append(1)

    for match in _PDF_HEX.finditer(value):
        keep(_pdf_hex(match.group(1)))
    outside = bytearray()
    position = 0
    for array in _PDF_ARRAY.finditer(value):
        content = array.group(1)
        outside += value[position:array.start()] + b" "
        position = array.end()
        joined = bytearray()
        for match in _PDF_LITERAL.finditer(content):
            joined += _pdf_literal(match.group(1))
        for match in _PDF_HEX.finditer(content):
            joined += _pdf_hex(match.group(1))
        keep(joined)
    outside += value[position:]
    for match in _PDF_LITERAL.finditer(outside):
        if b"\\" in match.group(1):
            keep(_pdf_literal(match.group(1)))
    return bytes(found[:-1])


def _pdf_filtered(raw: bytes) -> list[bytes]:
    stripped = raw.strip()
    decoded = []
    if stripped.endswith(b"~>"):
        try:
            decoded.append(base64.a85decode(stripped, adobe=True))
        except ValueError:
            pass
    if stripped.endswith(b">") and not stripped.startswith(b"<<"):
        hexadecimal = _pdf_hex(stripped[:-1])
        if hexadecimal:
            decoded.append(hexadecimal)
    return decoded


def _inflated(raw, budget: list[int]) -> bytes | None:
    view = memoryview(raw)
    limit = max(budget[0], 0) + 1
    stream = zlib.decompressobj()
    output = []
    produced = position = 0
    pending = b""
    full = False
    step = INFLATE_FIRST_STEP
    try:
        while not stream.eof and produced < limit:
            if not pending and not full:
                if position >= len(view):
                    break
                pending = view[position:position + INFLATE_WINDOW]
                position += INFLATE_WINDOW
            allowed = min(step, limit - produced)
            data = stream.decompress(pending, allowed)
            pending = stream.unconsumed_tail
            full = len(data) >= allowed
            produced += len(data)
            step = min(max(step, produced), INFLATE_STEP)
            output.append(data)
    except zlib.error:
        budget[0] -= produced + step if produced else 0
        return None
    return output[0] if len(output) == 1 else b"".join(output)


_CONTENT_ID_REFERENCE = re.compile(r"cid:([^\s\"'<>()]{1,998})", re.IGNORECASE)


def _neutral_content_id(match: re.Match) -> str:
    return "cid:" + hashlib.sha256(match.group(1).lower().encode("utf-8", "surrogatepass")).hexdigest()[:24]


def neutral_content_ids(html: str) -> str:
    return _rewritten_body(_CONTENT_ID_REFERENCE, _neutral_content_id, html) if html else html


def _may_hold_action(lowered: str) -> bool:
    return "off." in lowered or "block." in lowered


def _holds_action(lowered: bytes) -> bool:
    if (b"off." in lowered or b"block." in lowered) and _ACTION_LINK_BYTES.search(lowered):
        return True
    return any(start in lowered for start in _WIDE_ACTION_STARTS) and _ACTION_LINK_BYTES.search(lowered.replace(b"\x00", b"")) is not None


class Scrubber:
    def __init__(self, replacements: dict[str, str], protected: tuple[str, ...] | None = None, owner=None):
        self._owner = owner
        self._replacements = {form: target for source, target in replacements.items() if source for form in _address_forms(source.lower())}
        guarded = self._replacements if protected is None else [form for address in protected if address for form in _address_forms(address.lower())]
        self._guarded = list(dict.fromkeys(guarded))
        self._mapped = [pdf_text.MAX_MAPPED_CODES]
        self._read_markup: set[bytes] = set()
        self._work = MAX_MESSAGE_WORK
        groups = {}
        untagged = {}
        targets = {}
        for number, (source, target) in enumerate(self._replacements.items()):
            alternatives = [re.escape(variant) for variant in _variants(source)]
            untagged[f"r{number}"] = "|".join(alternatives)
            tagged = _subaddress(source) if source in self._guarded else None
            if tagged:
                alternatives.append(tagged)
            groups[f"r{number}"] = "|".join(alternatives)
            targets[f"r{number}"] = target
        self._targets = targets
        self._encoded_targets = {name: target.encode("utf-8") for name, target in targets.items()}
        pattern, plain = ("|".join(f"(?P<{name}>{alternatives})" for name, alternatives in forms.items()) for forms in (groups, untagged))
        self._text = re.compile(pattern, re.IGNORECASE) if pattern else None
        self._bytes = re.compile(pattern.encode("utf-8"), re.IGNORECASE) if pattern else None
        self._plain_bytes = re.compile(plain.encode("utf-8"), re.IGNORECASE) if plain else None
        self._tagged_text = _TaggedAddress(self._guarded, False)
        self._tagged_bytes = _TaggedAddress(self._guarded, True)
        self._tag_starts = {address.rpartition("@")[0].split("+", 1)[0].encode("utf-8") + plus for address in self._guarded if "@" in address for plus in (b"+", b"%2b")}
        self._needles = self._build_needles()
        self._shortest = min((len(needle) for needle in self._needles), default=0)
        if self._guarded:
            self._shortest = min(self._shortest, ACTION_TOKEN_SHORTEST)

    def _build_needles(self) -> list[bytes]:
        needles = []
        for address in self._guarded:
            for form in _address_forms(address):
                for variant in _variants(form):
                    needles.append(variant.lower().encode("utf-8"))
                for encoding in WIDE_ENCODINGS:
                    needles.append(form.encode(encoding))
        return list(dict.fromkeys(needles))

    def text(self, value: str) -> str:
        return self._without_disguised(self._rewritten(value))

    def _without_disguised(self, value: str) -> str:
        if not self._guarded or not _DISGUISED.search(value):
            return value
        shortest = min(map(len, self._guarded))
        return "".join(
            _rewritten_body(_LINK_RUN, lambda match: self._undisguised(match.group()) if len(match.group()) >= shortest else match.group(), part)
            if self._found_disguised(part) else part
            for part in _runs(value)
        )

    def _found_disguised(self, value: str) -> bool:
        if not _DISGUISED.search(value):
            return False
        bare = _INVISIBLES.sub("", value)
        return (bare != value and self._found_text(bare)) or self._found_encoded(bare)

    def _undisguised(self, run: str) -> str:
        bare = _INVISIBLES.sub("", run)
        if bare != run and self._found_text(bare):
            run = bare = self._rewritten(bare)
        if self._found_encoded(bare):
            return REMOVED_LINK
        return run

    def _found_encoded(self, value: str) -> bool:
        views = [value, _DASHED_ESCAPE.sub(r"%\1", value)] if GATEWAY in value.lower() else [value]
        return any("%" in view and _found_in_layers(view, unquote, lambda layer: self._found_text(_INVISIBLES.sub("", layer))) for view in views)

    def _rewritten(self, value: str) -> str:
        if not value or not self._text:
            return value or ""
        if self._guarded and _may_hold_action(value.lower()):
            value = _ACTION_LINK.sub("", value)
        return _rewritten_body(self._text, lambda match: self._targets[match.lastgroup], value)

    def content(self, value: bytes) -> bytes:
        if not value or not self._bytes:
            return value
        lowered = value.lower()
        if self._guarded and (b"off." in lowered or b"block." in lowered):
            value = _ACTION_LINK_BYTES.sub(b"", value)
            lowered = value.lower()
        pattern = self._plain_bytes
        if self._tagged_bytes.found(lowered):
            self._spend(sum(lowered.count(start) for start in self._tag_starts) * SUBADDRESS_WORK)
            pattern = self._bytes
        del lowered
        return _substituted(pattern, self._encoded_target, value, MAX_INSPECTED_BYTES)

    def _encoded_target(self, match: re.Match) -> bytes:
        self._spend(REPLACED_WORK)
        return self._encoded_targets[match.lastgroup]

    def _found_text(self, value: str) -> bool:
        lowered = (value or "").lower()
        if any(address in lowered for address in self._guarded):
            return True
        if self._guarded and _may_hold_action(lowered) and _ACTION_LINK.search(lowered):
            return True
        return self._tagged_text.found(lowered)

    def _spend(self, amount: int) -> None:
        if amount > self._work:
            raise _TooLarge()
        self._work -= amount

    def _found_markup(self, value: str) -> bool:
        return self._markup_found(value.encode("utf-8", "replace"))

    def _found_markup_bytes(self, content: bytes) -> bool:
        digest = hashlib.sha256(content).digest()
        if digest in self._read_markup:
            return False
        self._spend(content.count(b"<") * TAG_WORK + content.count(b"=") * EQUAL_WORK + content.count(b"&") * ENTITY_WORK + content.count(b"%") * PERCENT_WORK)
        if self._markup_found(content, self._spend):
            return True
        self._read_markup.add(digest)
        return False

    def _markup_found(self, content: bytes, spend=None) -> bool:
        if self._found_windows(content, True, spend):
            return True
        stripped = _without_tags(content)
        return len(stripped) < len(content) and self._found_windows(stripped, False, spend)

    def _found_windows(self, content: bytes, quoted: bool, spend) -> bool:
        seen = bare = ""
        for view in _unescaped_windows(content, spend):
            seen += view
            bare += _INVISIBLES.sub("", view)
            if self._found_text(seen) or (bare != seen and self._found_text(bare)):
                return True
            if quoted and ("%" in seen or GATEWAY in seen.lower()) and self._found_encoded(seen):
                return True
            seen, bare = seen[-MARKUP_OVERLAP:], bare[-MARKUP_OVERLAP:]
        return False

    def html(self, value: str) -> tuple[str, str]:
        scrubbed = self._rewritten(value)
        if not scrubbed:
            return "", ""
        if not self._found_markup(scrubbed):
            return scrubbed, ""
        return "", self.text(html_to_text(scrubbed).translate(_INVISIBLE))

    def _found_bytes(self, value: bytes) -> bool:
        if not value:
            return False
        if self._found_plain(value):
            return True
        if b"%25" in value and self._found_layers(value):
            return True
        if not self._guarded or GATEWAY.encode() not in value.lower():
            return False
        self._spend(value.count(b"-") * PERCENT_WORK)
        return self._found_layers(_undashed_bytes(value))

    def _found_plain(self, value: bytes) -> bool:
        lowered = value.lower()
        if any(needle in lowered for needle in self._needles):
            return True
        if self._guarded and _holds_action(lowered):
            return True
        return self._tagged_bytes.found(lowered)

    def _found_layers(self, value: bytes) -> bool:
        def decode(layer: bytes) -> bytes:
            self._spend(layer.count(b"%") * PERCENT_WORK)
            return _unquoted_bytes(layer)

        return _found_in_layers(value, decode, self._found_plain)

    def _hides_address(self, content: bytes) -> bool:
        letters = content.decode("utf-8", "ignore")
        bare = _INVISIBLES.sub("", letters)
        return len(bare) < len(letters) and self._found_text(bare)

    def _inspect(self, value: bytes, budget: list[int], depth: int = 0, whole: bool = True) -> bool:
        budget[0] -= len(value)
        if budget[0] < 0:
            raise _TooLarge()
        self._spend((value.count(b"=\n") + value.count(b"=\r")) * SOFT_BREAK_WORK)
        if b"\\" in value:
            self._spend((value.count(b"\\u") + value.count(b"\\x") + value.count(b"\\U")) * CODE_WORK)
        if self._found_bytes(value) or any(self._found_bytes(view) for view in _unfolded(value)):
            return True
        if _opaque(value, whole):
            raise _Opaque()
        fields, message = _message_head(value) or (b"", value)
        plain = _mime_head(value)
        mime = plain or _MIME_FIELD.search(fields) is not None
        if fields and not mime and self._inspect_mime(fields, budget, depth):
            return True
        if depth > MAX_DEPTH:
            if mime or _container(value):
                raise _Opaque()
            return self._inspect_encoded(value, budget, depth)
        if value.startswith(ZIP_MAGIC):
            return self._inspect_zip(value, budget, depth)
        if value[TAR_MAGIC_OFFSET:TAR_MAGIC_OFFSET + len(TAR_MAGIC)] == TAR_MAGIC:
            found = self._inspect_tar(value, budget, depth)
            if found is not None:
                return found
        if PDF_MAGIC in value[:PDF_HEADER_WINDOW]:
            return self._inspect_pdf(value, budget, depth)
        for magic, opener, trailer in COMPRESSED_FORMATS:
            if value.startswith(magic) and self._inspect_compressed(value, magic, opener, trailer, budget, depth):
                return True
        if PNG_MAGIC in value and self._inspect_png(value, budget, depth):
            return True
        if mime:
            found = self._inspect_mime(message, budget, depth)
            if found or (plain and message is value and found is not None):
                return found
        if _prefixed_zip(value) and self._inspect_zip(value, budget, depth):
            return True
        if any(self._inspect(data, budget, depth + 1, whole=False) for data in _text_decoded(value, budget)):
            return True
        return self._inspect_encoded(value, budget, depth)

    def _inspect_compressed(self, value: bytes, magic: bytes, opener, trailer: int, budget: list[int], depth: int) -> bool:
        view = memoryview(value)
        held = len(view) - trailer
        room = budget[0]
        output = []
        position = 0
        members = 0
        complete = True
        while complete and view[position:position + len(magic)] == magic:
            members += 1
            if members > MAX_ARCHIVE_ENTRIES:
                raise _TooLarge()
            self._spend(MEMBER_WORK)
            stream = opener()
            pending = b""
            full = False
            while not stream.eof:
                if not pending and not full:
                    if position >= len(view):
                        break
                    end = min(position + INFLATE_WINDOW, held) if position < held else len(view)
                    pending = view[position:end]
                    position = end
                try:
                    data = stream.decompress(pending, min(room + 1, INFLATE_STEP))
                except (zlib.error, OSError, EOFError, ValueError):
                    complete = False
                    break
                pending = getattr(stream, "unconsumed_tail", b"")
                full = len(data) >= INFLATE_STEP or not getattr(stream, "needs_input", True)
                room -= len(data)
                if room < 0:
                    raise _TooLarge()
                output.append(data)
            position -= len(stream.unused_data) if stream.eof else 0
            complete = complete and stream.eof
        inflated = output[0] if len(output) == 1 else b"".join(output)
        output.clear()
        return bool(inflated) and self._inspect(inflated, budget, depth + 1)

    def _inspect_png(self, value: bytes, budget: list[int], depth: int) -> bool:
        view = memoryview(value)
        for match in _PNG_TEXT.finditer(value):
            start = match.end()
            size = int.from_bytes(view[max(match.start() - 4, 0):match.start()])
            end = min(start + size, len(value))
            budget[0] -= ENCODED_RUN_COST + end - start
            if budget[0] < 0:
                raise _TooLarge()
            self._spend(PNG_TEXT_WORK)
            position = value.find(b"\x00", start, end) + 1
            if not position:
                continue
            if match.group(0) == b"iTXt":
                if value[position:position + 1] != b"\x01":
                    continue
                language = value.find(b"\x00", position + 2, end) + 1
                position = value.find(b"\x00", language, end) + 1 if language else 0
                if not position:
                    continue
            else:
                position += 1
            text = _inflated(view[position:end], budget)
            if text and self._inspect(text, budget, depth + 1, whole=False):
                return True
        return False

    def _inspect_encoded(self, value: bytes, budget: list[int], depth: int) -> bool:
        text = value.replace(b"\x00", b"") if b"\x00" in value[:4096] else value
        short = []
        needed = _shortest_run(self._shortest)
        for match in _ENCODED_RUN.finditer(text):
            if match.end() - match.start() < needed:
                self._spend(SHORT_RUN_WORK)
                continue
            run = _joined_run(match.group(0))
            self._spend(RUN_WORK + run.count(b"=") * EQUAL_WORK)
            for chunk in _run_chunks(run, self._shortest):
                budget[0] -= ENCODED_RUN_COST
                if budget[0] < 0:
                    raise _TooLarge()
                if any(self._found_bytes(_decoded_run(memoryview(chunk)[shift:])) for shift in (1, 2, 3)):
                    return True
                data = _decoded_run(chunk)
                del chunk
                if len(data) < SHORT_DECODED_BYTES and not data.startswith(CONTAINER_MAGICS):
                    short.append(data)
                elif self._inspect(data, budget, depth, whole=False):
                    return True
        return bool(short) and self._inspect(b"\x01".join(short), budget, depth, whole=False)

    def _count_entries(self, value: bytes) -> None:
        entries = _directory_entries(value)
        if entries > MAX_ARCHIVE_ENTRIES:
            raise _TooLarge()
        self._spend(entries * ENTRY_WORK)

    def _inspect_zip(self, value: bytes, budget: list[int], depth: int) -> bool:
        self._count_entries(value)
        try:
            with zipfile.ZipFile(io.BytesIO(value)) as archive:
                entries = archive.infolist()
                if len(entries) > MAX_ARCHIVE_ENTRIES:
                    raise _TooLarge()
                for info in entries:
                    if info.is_dir():
                        continue
                    if info.flag_bits & 0x1:
                        raise _Opaque()
                    if info.file_size > budget[0]:
                        raise _TooLarge()
                    try:
                        data = archive.read(info)
                    except _UNREADABLE_ENTRY:
                        raise _Opaque()
                    if self._inspect(data, budget, depth + 1) or self._markup_bytes_reveal(data):
                        return True
        except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, ValueError, OSError, EOFError):
            raise _Opaque()
        return False

    def _inspect_tar(self, value: bytes, budget: list[int], depth: int) -> bool | None:
        try:
            with tarfile.open(fileobj=io.BytesIO(value), mode="r:") as archive:
                for count, member in enumerate(archive, start=1):
                    if count > MAX_ARCHIVE_ENTRIES:
                        raise _TooLarge()
                    self._spend(TAR_ENTRY_WORK)
                    if not member.isfile():
                        continue
                    if member.size > budget[0]:
                        raise _TooLarge()
                    stream = archive.extractfile(member)
                    if stream is not None and self._inspect(stream.read(), budget, depth + 1):
                        return True
        except (tarfile.TarError, ValueError, OSError, EOFError):
            return None
        return False

    def _inspect_pdf_stream(self, raw: bytes, budget: list[int], depth: int, shown: list[bytes], cmaps: dict) -> bool:
        sources = [raw, *_pdf_filtered(raw)]
        decoded = sources[1:]
        for source in sources:
            inflated = _inflated(source, budget)
            if inflated:
                decoded.append(inflated)
        for candidate in sources + decoded[len(sources) - 1:]:
            pdf_text.charge(candidate, budget)
            self._spend(candidate.count(b"\\") * ESCAPE_WORK)
            available = self._mapped[0]
            found = pdf_text.parse_cmap(candidate, budget, self._mapped)
            if found:
                known = [cmaps.setdefault(pdf_text.mark(cmap), cmap) is not cmap for cmap in found]
                if all(known):
                    self._mapped[0] = available
                continue
            codes = pdf_text.shown_codes(candidate, _pdf_literal)
            if codes:
                shown.append(codes)
        for candidate in decoded:
            if self._found_bytes(_pdf_strings(candidate)) or self._inspect(candidate, budget, depth + 1, whole=False):
                return True
        return False

    def _inspect_pdf(self, value: bytes, budget: list[int], depth: int) -> bool:
        pdf_text.charge(value, budget)
        self._spend(value.count(b"\\") * ESCAPE_WORK)
        if self._found_bytes(_pdf_strings(value)):
            return True
        if _PDF_ENCRYPT.search(value):
            raise _Opaque()
        position = 0
        streams = 0
        shown: list[bytes] = []
        cmaps: dict = {}
        while True:
            start = value.find(b"stream", position)
            if start < 0:
                return self._pdf_text_reveals(shown, cmaps, budget)
            body = start + len(b"stream")
            if value.startswith(b"\r\n", body):
                body += 2
            elif value.startswith(b"\n", body):
                body += 1
            else:
                position = body
                continue
            end = value.find(b"endstream", body)
            if end < 0:
                return self._pdf_text_reveals(shown, cmaps, budget)
            position = end + len(b"endstream")
            streams += 1
            if streams > MAX_PDF_STREAMS:
                raise _TooLarge()
            if end > body and self._inspect_pdf_stream(value[body:end], budget, depth, shown, cmaps):
                return True

    def _pdf_text_reveals(self, shown: list[bytes], cmaps: dict, budget: list[int]) -> bool:
        return any(self._found_text(text) for text in pdf_text.readable(shown, list(cmaps.values()), budget))

    def _inspect_mime(self, value: bytes, budget: list[int], depth: int) -> bool | None:
        lines = value.count(b"\n") + value.count(b"\r") - value.count(b"\r\n")
        if lines > MAX_MIME_LINES or _HUGE_HEADER.search(value):
            raise _TooLarge()
        self._spend(MESSAGE_WORK + lines * LINE_WORK)
        try:
            mime_service.check_structure(value)
        except mime_service.Unparseable:
            raise _TooLarge()
        fields = mime_service.parsed_fields(value)
        boundaries = mime_service.boundaries(fields)
        self._spend(sum(map(_field_work, fields)) + lines * boundaries // 2 + mime_service.status_lines(value, fields) * PART_WORK)
        if boundaries:
            self._spend((value.count(b"\n--") + value.count(b"\r--")) * PART_WORK)
        try:
            parsed = message_from_bytes(value, policy=email_policy.default)
        except Exception:
            return None
        parts = list(islice(parsed.walk(), MAX_ARCHIVE_ENTRIES + 1))
        if len(parts) > MAX_ARCHIVE_ENTRIES:
            raise _TooLarge()
        try:
            named = [item for part in parts for item in part.raw_items()]
            fields = [field for _, field in named]
            if any(len(field) > MAX_HEADER_BYTES for field in fields):
                raise _TooLarge()
            self._spend(len(fields) * HEADER_WORK + sum(field.count("=?") for field in fields) * WORD_WORK + sum(map(_comment_marks, fields)) * COMMENT_WORK)
            fields += [parameter for name, field in named for parameter in self._parameters(name, field)]
            headers = [view for field in fields for view in _header_views(field)]
        except _TooLarge:
            raise
        except Exception:
            return None
        if any(self._found_text(header) for header in headers):
            return True
        aside = [text for part in parts for text in (part.preamble, part.epilogue)]
        aside.append("\n".join(line for part in parts for defect in part.defects if (line := getattr(defect, "line", None))))
        texts = [text.encode("utf-8", "replace") for text in aside if text]
        self._spend(len(texts) * PART_WORK)
        if any(self._inspect(data, budget, depth + 1, whole=False) for text in texts for data in _text_decoded(text, budget)):
            return True
        if self._inspect_encoded(b"\n:".join([*(field.encode("utf-8", "replace") for field in fields), *texts]), budget, depth):
            return True
        delegated = None
        for part in parts:
            if part.is_multipart():
                continue
            try:
                payload = part.get_payload(decode=True)
            except Exception:
                continue
            if not isinstance(payload, bytes) or payload == value:
                continue
            delegated = False
            if self._inspect(payload, budget, depth + 1):
                return True
        return delegated

    def _parameters(self, name: str, field: str) -> list[str]:
        if "*" not in field or name.lower() not in PARAMETER_FIELDS:
            return []
        self._spend(_field_work(field.encode("utf-8", "replace")))
        try:
            return [str(parameter) for parameter in email_policy.default.header_fetch_parse(name, field).params.values()]
        except Exception:
            return []

    def _assess_light(self, value: bytes, allowance: int) -> tuple[str | None, int] | None:
        if len(value) > LIGHT_INSPECTED_BYTES or allowance < LIGHT_INSPECTED_BYTES:
            return None
        local = [LIGHT_INSPECTED_BYTES]
        self._mapped = [LIGHT_MAPPED_CODES]
        with _light_inspection(), _memory(LIGHT_MEMORY_BYTES):
            try:
                verdict = REVEALS if self._inspect(value, local) else None
            except _Opaque:
                verdict = UNVERIFIABLE
            except (_TooLarge, pdf_text.TooMuchText):
                return None
        return verdict, LIGHT_INSPECTED_BYTES - max(local[0], 0)

    def assess(self, value: bytes, budget: list[int] | None = None) -> str | None:
        if not self._guarded or not value:
            return None
        allowance = MAX_INSPECTED_BYTES if budget is None else min(MAX_INSPECTED_BYTES, max(budget[0], 0))
        local = [allowance]
        try:
            light = self._assess_light(value, allowance)
            if light is not None:
                verdict, spent = light
                local[0] = allowance - spent
                return verdict
            HEAVY.enter(self._owner)
            try:
                self._mapped = [pdf_text.MAX_MAPPED_CODES]
                with _memory(HEAVY_MEMORY_BYTES):
                    return REVEALS if self._inspect(value, local) else None
            finally:
                HEAVY.leave(self._owner)
        except Busy:
            raise
        except (_TooLarge, pdf_text.TooMuchText):
            local[0] = 0
            return UNVERIFIABLE
        except _Opaque:
            return UNVERIFIABLE
        except Exception as exc:
            logger.error("Pièce jointe non inspectée : %s", type(exc).__name__)
            return UNVERIFIABLE
        finally:
            if budget is not None:
                budget[0] -= allowance - max(local[0], 0)

    def reveals(self, value: bytes) -> bool:
        return self.assess(value) is not None

    @contextmanager
    def _slot(self, size: int):
        if size <= LIGHT_INSPECTED_BYTES:
            with _light_inspection(), _memory(LIGHT_MEMORY_BYTES):
                yield
            return
        HEAVY.enter(self._owner)
        try:
            with _memory(HEAVY_MEMORY_BYTES):
                yield
        finally:
            HEAVY.leave(self._owner)

    def _rewrite_office(self, content: bytes, budget: list[int]) -> bytes | None:
        self._count_entries(content)
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as source:
                entries = source.infolist()
                size = sum(info.file_size for info in entries)
                if len(entries) > MAX_ARCHIVE_ENTRIES or size > min(MAX_INSPECTED_BYTES, budget[0]):
                    return None
                budget[0] -= size
                refund = size // 2
                try:
                    output = io.BytesIO()
                    with self._slot(size), zipfile.ZipFile(output, "w") as target:
                        for info in entries:
                            data = source.read(info)
                            if info.filename.lower().endswith(OFFICE_PARTS):
                                data = self.content(data)
                                if self._markup_bytes_reveal(data):
                                    raise _Reveals()
                            target.writestr(info, data)
                    refund = size
                finally:
                    budget[0] += refund
                return output.getvalue()
        except (zipfile.LargeZipFile, *_UNREADABLE_ENTRY):
            return None

    def _markup_bytes_reveal(self, content: bytes) -> bool:
        if not self._guarded or content[:SNIFF_BYTES].lstrip(b"\xef\xbb\xbf \t\r\n")[:1] != b"<":
            return False
        return self._found_markup_bytes(content)

    def _markup_reveals(self, filename: str, content: bytes, content_type: str) -> bool:
        if not self._guarded or not (is_html(filename, content_type) or content[:SNIFF_BYTES].lstrip()[:1] == b"<"):
            return False
        if b"&" not in content and b"<" not in content and b"%" not in content:
            return False
        with self._slot(len(content)):
            return self._found_markup_bytes(content)

    def _readable_card(self, content: bytes) -> bytes:
        unfolded = _without_folding(content, _HARD_FOLDING, rb"\1")
        return unfolded if len(unfolded) < len(content) and self._found_bytes(unfolded) and not self._found_bytes(content) else content

    def screen(self, item: tuple[str, bytes, str], index: int, budget: list[int] | None = None) -> tuple[tuple[str, bytes, str] | None, str | None]:
        try:
            return self._screen(item, index, message_budget() if budget is None else budget)
        except Busy:
            raise
        except _TooLarge:
            return None, UNVERIFIABLE
        except Exception as exc:
            logger.error("Pièce jointe non inspectée : %s", type(exc).__name__)
            return None, UNVERIFIABLE

    def _screen(self, item: tuple[str, bytes, str], index: int, budget: list[int]) -> tuple[tuple[str, bytes, str] | None, str | None]:
        filename, content, content_type = item
        name = safe_filename(self.text(filename), mime_service.fallback_name(index, content_type))
        if is_signature(filename, content, content_type):
            return None, SIGNATURE
        if is_calendar(filename, content_type):
            content = _without_folding(content, _HARD_FOLDING, rb"\1")
        elif is_card(filename, content_type):
            content = self._readable_card(content)
        if is_text_like(filename, content_type):
            content = self.content(content)
            if self._guarded and self._hides_address(content):
                return None, REVEALS
        elif is_office(filename, content):
            try:
                content = self._rewrite_office(content, budget)
            except _Reveals:
                return None, REVEALS
        if content is None:
            return None, UNVERIFIABLE
        verdict = self.assess(content, budget)
        if verdict is None and self._markup_reveals(filename, content, content_type):
            verdict = REVEALS
        if verdict is not None:
            return None, verdict
        return (name, content, content_type), None

    def attachment(self, item: tuple[str, bytes, str], index: int) -> tuple[str, bytes, str] | None:
        return self.screen(item, index)[0]


def message_budget() -> list[int]:
    return [MAX_MESSAGE_INSPECTED_BYTES]


def redirect_organizer(item: tuple[str, bytes, str], organizer: str, reply_address: str) -> tuple[str, bytes, str]:
    filename, content, content_type = item
    if not organizer or not is_calendar(filename, content_type):
        return item
    pattern = re.compile(
        rb"(?im)^(ORGANIZER\b[^\r\n]*?:mailto:)" + re.escape(organizer.encode("utf-8")) + rb"[ \t]*(?=\r?$)"
    )
    target = reply_address.encode("utf-8")
    rewritten = _substituted(pattern, lambda match: match.group(1) + target, _without_folding(content))
    return mime_service.replaced(item, content=rewritten)
