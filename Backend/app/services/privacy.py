import base64
import bz2
import html as html_lib
import io
import re
import tarfile
import zipfile
import zlib
from email import message_from_bytes, policy as email_policy
from urllib.parse import quote, unquote

TEXT_TYPES = ("application/ics", "application/json", "application/xml", "message/rfc822")
TEXT_EXTENSIONS = (".ics", ".ifb", ".vcf", ".vcs", ".eml", ".txt", ".csv", ".htm", ".html", ".md", ".xml", ".json")
CALENDAR_EXTENSIONS = (".ics", ".ifb", ".vcs")
OFFICE_EXTENSIONS = (".docx", ".docm", ".dotx", ".xlsx", ".xlsm", ".pptx", ".pptm", ".odt", ".ods", ".odp", ".odg")
OFFICE_PARTS = (".xml", ".rels", ".vml")
HTML_AT_ENTITIES = ("&#64;", "&#x40;", "&commat;")
MAX_FILENAME_LENGTH = 200
MAX_INSPECTED_BYTES = 100 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 2000
ZIP_MAGIC = b"PK\x03\x04"
PDF_MAGIC = b"%PDF"
COMPRESSED_FORMATS = (
    (b"\x1f\x8b", lambda: zlib.decompressobj(wbits=31), 8),
    (b"BZh", bz2.BZ2Decompressor, 10),
)
INFLATE_WINDOW = 65536
CONTAINER_MAGICS = (ZIP_MAGIC, PDF_MAGIC, *(magic for magic, _, _ in COMPRESSED_FORMATS))
SHORT_DECODED_BYTES = 256
REVEALS = "reveals"
UNVERIFIABLE = "unverifiable"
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
_TAG = re.compile(r"<[^>]*>")
_BLOCK_END = re.compile(r"(?i)<br\s*/?>|</(p|div|li|tr|h[1-6]|blockquote)>")
_PDF_STREAM = re.compile(rb"stream\r?\n(.*?)endstream", re.S)
_PGP_ARMORED_MESSAGE = re.compile(rb"(?im)(?:^|\\n|<br\s*/?>|[\"'])[ \t>]*-----begin pgp message-----[ \t]*(?:\r?$|\\r|\\n|<br)")
_ENCODED_BREAK = rb"(?:[ \t]*(?:\r\n?|\n|\\r\\n|\\n|\\r|<[bB][rR]\s*/?>)+[ \t>|]*)"
_ENCODED_RUN = re.compile(rb"[A-Za-z0-9+/_-]{16,}=*(?:" + _ENCODED_BREAK + rb"[A-Za-z0-9+/_-]+=*)*+")
_ENCODED_SEPARATOR = re.compile(_ENCODED_BREAK)
_ENCODED_PADDING = re.compile(rb"=+")
_URL_SAFE_ALPHABET = bytes.maketrans(b"-_", b"+/")


class _TooLarge(Exception):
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
    if _PGP_ARMORED_MESSAGE.search(value[:65536]) or _encrypted_der(value):
        return True
    return whole and (value.startswith(UNIX_COMPRESS_MAGIC) or _pgp_opaque(value) or _zlib_stream(value))


def _variants(address: str) -> list[str]:
    encoded = quote(address, safe="")
    entities = [address.replace("@", entity) for entity in HTML_AT_ENTITIES]
    return list(dict.fromkeys((address, encoded, address.replace("@", "=40"), *entities)))


def _pattern(addresses: list[str]) -> str:
    return "|".join(re.escape(variant) for address in addresses for variant in _variants(address))


def is_text_like(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind.startswith("text/") or kind in TEXT_TYPES or (filename or "").lower().endswith(TEXT_EXTENSIONS)


def is_calendar(filename: str, content_type: str) -> bool:
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind in ("text/calendar", "application/ics") or (filename or "").lower().endswith(CALENDAR_EXTENSIONS)


def is_office(filename: str, content: bytes) -> bool:
    return (filename or "").lower().endswith(OFFICE_EXTENSIONS) and content.startswith(ZIP_MAGIC)


def safe_filename(filename: str, fallback: str) -> str:
    name = re.split(r"[\/]", filename or "")[-1]
    name = "".join(ch for ch in name if ch.isprintable()).strip().strip(".")
    return name[:MAX_FILENAME_LENGTH] or fallback


def _decoded(chunk: bytes) -> bytes:
    usable = len(chunk) - (len(chunk) % 4 == 1)
    try:
        return base64.b64decode(chunk[:usable] + b"=" * (-usable % 4))
    except ValueError:
        return b""


def html_to_text(value: str) -> str:
    lines = html_lib.unescape(_TAG.sub("", _BLOCK_END.sub("\n", value or ""))).splitlines()
    return "\n".join(" ".join(line.split()) for line in lines).strip()


class Scrubber:
    def __init__(self, replacements: dict[str, str], protected: tuple[str, ...] | None = None):
        self._replacements = {source.lower(): target for source, target in replacements.items() if source}
        lookup = {}
        for source, target in self._replacements.items():
            for variant in _variants(source):
                lookup[variant.lower()] = target
        self._lookup = lookup
        pattern = _pattern(list(self._replacements))
        self._text = re.compile(pattern, re.IGNORECASE) if pattern else None
        self._bytes = re.compile(pattern.encode("utf-8"), re.IGNORECASE) if pattern else None
        guarded = self._replacements if protected is None else [address.lower() for address in protected if address]
        self._guarded = list(guarded)
        self._needles = self._build_needles()
        self._shortest = min((len(needle) for needle in self._needles), default=0)

    def _build_needles(self) -> list[bytes]:
        needles = []
        for address in self._guarded:
            for variant in _variants(address):
                needles.append(variant.lower().encode("utf-8"))
            needles.append(address.encode("utf-16-le"))
            needles.append(address.encode("utf-16-be"))
        return list(dict.fromkeys(needles))

    def text(self, value: str) -> str:
        if not value or not self._text:
            return value or ""
        return self._text.sub(lambda match: self._lookup[match.group(0).lower()], value)

    def content(self, value: bytes) -> bytes:
        if not value or not self._bytes:
            return value
        return self._bytes.sub(lambda match: self._lookup[match.group(0).decode("utf-8").lower()].encode("utf-8"), value)

    def _found_text(self, value: str) -> bool:
        lowered = (value or "").lower()
        return any(address in lowered for address in self._guarded)

    def html(self, value: str) -> tuple[str, str]:
        scrubbed = self.text(value)
        if not scrubbed:
            return "", ""
        views = (
            html_lib.unescape(scrubbed),
            html_lib.unescape(_TAG.sub("", scrubbed)),
            unquote(html_lib.unescape(scrubbed)),
        )
        if not any(self._found_text(view) for view in views):
            return scrubbed, ""
        return "", self.text(html_to_text(scrubbed))

    def _found_bytes(self, value: bytes) -> bool:
        if not value:
            return False
        lowered = value.lower()
        return any(needle in lowered for needle in self._needles)

    def _inspect(self, value: bytes, budget: list[int], depth: int = 0, whole: bool = True) -> bool:
        budget[0] -= len(value)
        if budget[0] < 0:
            raise _TooLarge()
        if self._found_bytes(value):
            return True
        if _opaque(value, whole):
            raise _Opaque()
        if depth <= 2:
            if value.startswith(ZIP_MAGIC):
                return self._inspect_zip(value, budget, depth)
            if value[TAR_MAGIC_OFFSET:TAR_MAGIC_OFFSET + len(TAR_MAGIC)] == TAR_MAGIC:
                found = self._inspect_tar(value, budget, depth)
                if found is not None:
                    return found
            if value.startswith(PDF_MAGIC):
                return self._inspect_pdf(value, budget, depth)
            for magic, opener, trailer in COMPRESSED_FORMATS:
                if value.startswith(magic) and self._inspect_compressed(value, magic, opener, trailer, budget, depth):
                    return True
            head = value[:65536].lower()
            if b"\ncontent-type:" in head or head.startswith(b"content-type:"):
                found = self._inspect_mime(value, budget, depth)
                if found is not None:
                    return found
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
            stream = opener()
            while not stream.eof and position < len(view):
                end = min(position + INFLATE_WINDOW, held) if position < held else len(view)
                try:
                    data = stream.decompress(view[position:end], room + 1)
                except (zlib.error, OSError, EOFError, ValueError):
                    complete = False
                    break
                position = end - len(stream.unused_data)
                room -= len(data)
                if room < 0:
                    raise _TooLarge()
                output.append(data)
            complete = complete and stream.eof
        return any(output) and self._inspect(b"".join(output), budget, depth + 1)

    def _inspect_encoded(self, value: bytes, budget: list[int], depth: int) -> bool:
        text = value.replace(b"\x00", b"") if b"\x00" in value[:4096] else value
        short = []
        for match in _ENCODED_RUN.finditer(text):
            run = _ENCODED_SEPARATOR.sub(b"", match.group(0)).translate(_URL_SAFE_ALPHABET)
            for chunk in _ENCODED_PADDING.split(run):
                if len(chunk) * 3 // 4 < self._shortest:
                    continue
                if any(self._found_bytes(_decoded(chunk[shift:])) for shift in (1, 2, 3)):
                    return True
                data = _decoded(chunk)
                if len(data) < SHORT_DECODED_BYTES and not data.startswith(CONTAINER_MAGICS):
                    short.append(data)
                elif self._inspect(data, budget, depth, whole=False):
                    return True
        return bool(short) and self._inspect(b"\x01".join(short), budget, depth, whole=False)

    def _inspect_zip(self, value: bytes, budget: list[int], depth: int) -> bool:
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
                    except (RuntimeError, NotImplementedError):
                        raise _Opaque()
                    if self._inspect(data, budget, depth + 1):
                        return True
        except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, ValueError, OSError, EOFError):
            return False
        return False

    def _inspect_tar(self, value: bytes, budget: list[int], depth: int) -> bool | None:
        try:
            with tarfile.open(fileobj=io.BytesIO(value), mode="r:") as archive:
                for count, member in enumerate(archive, start=1):
                    if count > MAX_ARCHIVE_ENTRIES:
                        raise _TooLarge()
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

    def _inspect_pdf(self, value: bytes, budget: list[int], depth: int) -> bool:
        for match in _PDF_STREAM.finditer(value):
            inflater = zlib.decompressobj()
            try:
                data = inflater.decompress(match.group(1), max(budget[0], 0) + 1)
            except zlib.error:
                continue
            if self._inspect(data, budget, depth + 1, whole=False):
                return True
        return False

    def _inspect_mime(self, value: bytes, budget: list[int], depth: int) -> bool | None:
        try:
            parsed = message_from_bytes(value, policy=email_policy.default)
            headers = [str(header) for _, header in parsed.items()]
        except Exception:
            return None
        if any(self._found_text(header) for header in headers):
            return True
        delegated = None
        for part in parsed.walk():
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

    def assess(self, value: bytes) -> str | None:
        if not self._guarded or not value:
            return None
        try:
            return REVEALS if self._inspect(value, [MAX_INSPECTED_BYTES]) else None
        except (_TooLarge, _Opaque):
            return UNVERIFIABLE

    def reveals(self, value: bytes) -> bool:
        return self.assess(value) is not None

    def _rewrite_office(self, content: bytes) -> bytes | None:
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as source:
                entries = source.infolist()
                if len(entries) > MAX_ARCHIVE_ENTRIES or sum(info.file_size for info in entries) > MAX_INSPECTED_BYTES:
                    return None
                output = io.BytesIO()
                with zipfile.ZipFile(output, "w") as target:
                    for info in entries:
                        data = source.read(info)
                        if info.filename.lower().endswith(OFFICE_PARTS):
                            data = self.content(data)
                        target.writestr(info, data)
                return output.getvalue()
        except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, RuntimeError, NotImplementedError, ValueError, OSError, EOFError):
            return None

    def screen(self, item: tuple[str, bytes, str], index: int) -> tuple[tuple[str, bytes, str] | None, str | None]:
        filename, content, content_type = item
        name = safe_filename(self.text(filename), f"piece-{index}")
        if is_calendar(filename, content_type):
            content = _FOLDING.sub(b"", content)
        if is_text_like(filename, content_type):
            content = self.content(content)
        elif is_office(filename, content):
            content = self._rewrite_office(content)
        if content is None:
            return None, UNVERIFIABLE
        verdict = self.assess(content)
        if verdict is not None:
            return None, verdict
        return (name, content, content_type), None

    def attachment(self, item: tuple[str, bytes, str], index: int) -> tuple[str, bytes, str] | None:
        return self.screen(item, index)[0]


def redirect_organizer(item: tuple[str, bytes, str], organizer: str, reply_address: str) -> tuple[str, bytes, str]:
    filename, content, content_type = item
    if not organizer or not is_calendar(filename, content_type):
        return item
    pattern = re.compile(
        rb"(?im)^(ORGANIZER\b[^\r\n]*?:mailto:)" + re.escape(organizer.encode("utf-8")) + rb"[ \t]*(?=\r?$)"
    )
    rewritten = pattern.sub(lambda match: match.group(1) + reply_address.encode("utf-8"), _FOLDING.sub(b"", content))
    return filename, rewritten, content_type
