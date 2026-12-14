import base64
import bz2
import html as html_lib
import io
import re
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
_FOLDING = re.compile(rb"\r?\n[ \t]")
_TAG = re.compile(r"<[^>]*>")
_BLOCK_END = re.compile(r"(?i)<br\s*/?>|</(p|div|li|tr|h[1-6]|blockquote)>")
_PDF_STREAM = re.compile(rb"stream\r?\n(.*?)endstream", re.S)
_ENCODED_BREAK = rb"(?:[ \t]*(?:\r\n?|\n|\\r\\n|\\n|\\r|<[bB][rR]\s*/?>)+[ \t>|]*)"
_ENCODED_RUN = re.compile(rb"[A-Za-z0-9+/_-]{16,}=*(?:" + _ENCODED_BREAK + rb"[A-Za-z0-9+/_-]+=*)*")
_ENCODED_SEPARATOR = re.compile(_ENCODED_BREAK)
_ENCODED_PADDING = re.compile(rb"=+")
_URL_SAFE_ALPHABET = bytes.maketrans(b"-_", b"+/")


class _TooLarge(Exception):
    pass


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

    def _inspect(self, value: bytes, budget: list[int], depth: int = 0) -> bool:
        budget[0] -= len(value)
        if budget[0] < 0:
            raise _TooLarge()
        if self._found_bytes(value):
            return True
        if depth <= 2:
            if value.startswith(ZIP_MAGIC):
                return self._inspect_zip(value, budget, depth)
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
        shifted = []
        for match in _ENCODED_RUN.finditer(text):
            run = _ENCODED_SEPARATOR.sub(b"", match.group(0)).translate(_URL_SAFE_ALPHABET)
            for chunk in _ENCODED_PADDING.split(run):
                if len(chunk) * 3 // 4 < self._shortest:
                    continue
                data = _decoded(chunk)
                shifted.extend(_decoded(chunk[shift:]) for shift in (1, 2, 3))
                if len(data) < SHORT_DECODED_BYTES and not data.startswith(CONTAINER_MAGICS):
                    short.append(data)
                elif self._inspect(data, budget, depth):
                    return True
        if self._found_bytes(b"\x01".join(shifted)):
            return True
        return bool(short) and self._inspect(b"\x01".join(short), budget, depth)

    def _inspect_zip(self, value: bytes, budget: list[int], depth: int) -> bool:
        try:
            with zipfile.ZipFile(io.BytesIO(value)) as archive:
                entries = archive.infolist()
                if len(entries) > MAX_ARCHIVE_ENTRIES:
                    raise _TooLarge()
                for info in entries:
                    if info.is_dir():
                        continue
                    if info.file_size > budget[0]:
                        raise _TooLarge()
                    try:
                        data = archive.read(info)
                    except (RuntimeError, NotImplementedError):
                        continue
                    if self._inspect(data, budget, depth + 1):
                        return True
        except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, ValueError, OSError, EOFError):
            return False
        return False

    def _inspect_pdf(self, value: bytes, budget: list[int], depth: int) -> bool:
        for match in _PDF_STREAM.finditer(value):
            inflater = zlib.decompressobj()
            try:
                data = inflater.decompress(match.group(1), max(budget[0], 0) + 1)
            except zlib.error:
                continue
            if self._inspect(data, budget, depth + 1):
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

    def reveals(self, value: bytes) -> bool:
        if not self._guarded or not value:
            return False
        try:
            return self._inspect(value, [MAX_INSPECTED_BYTES])
        except _TooLarge:
            return True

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

    def attachment(self, item: tuple[str, bytes, str], index: int) -> tuple[str, bytes, str] | None:
        filename, content, content_type = item
        name = safe_filename(self.text(filename), f"piece-{index}")
        if is_calendar(filename, content_type):
            content = _FOLDING.sub(b"", content)
        if is_text_like(filename, content_type):
            content = self.content(content)
        elif is_office(filename, content):
            content = self._rewrite_office(content)
        if content is None or self.reveals(content):
            return None
        return name, content, content_type


def redirect_organizer(item: tuple[str, bytes, str], organizer: str, reply_address: str) -> tuple[str, bytes, str]:
    filename, content, content_type = item
    if not organizer or not is_calendar(filename, content_type):
        return item
    pattern = re.compile(
        rb"(?im)^(ORGANIZER\b[^\r\n]*?:mailto:)" + re.escape(organizer.encode("utf-8")) + rb"[ \t]*(?=\r?$)"
    )
    rewritten = pattern.sub(lambda match: match.group(1) + reply_address.encode("utf-8"), _FOLDING.sub(b"", content))
    return filename, rewritten, content_type
