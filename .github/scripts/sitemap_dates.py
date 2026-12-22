import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
FRONT = ROOT / "veilix-frontend"
SITEMAP = FRONT / "app" / "sitemap.ts"
STATE = ROOT / ".github" / "sitemap-hashes.json"
PAGES_TEXT = FRONT / "lib" / "translations-pages.ts"
PAGES_META = FRONT / "lib" / "content" / "site-pages.ts"
ROUTES = FRONT / "lib" / "i18n-routes.ts"
POSTS = [FRONT / "content" / "blog", FRONT / "content" / "blog-en"]
TEXT_IMPORT = re.compile(r"from '@/(lib/content/(?!(?:i18n|site-pages)')[\w-]+|lib/pricing-faq)'")

SECTIONS = {
    "/pricing": "pricing",
    "/securite": "securite",
    "/confidentialite": "confidentialite",
    "/conditions-utilisation": "cgu",
    "/contact": "contact",
    "/faq": "faq",
    "/a-propos": "apropos",
    "/beta": "beta",
}

HOME_SOURCES = [
    FRONT / "app" / "page.tsx",
    FRONT / "app" / "layout.tsx",
    FRONT / "app" / "en" / "page.tsx",
    FRONT / "lib" / "translations.ts",
    FRONT / "lib" / "translations-home.ts",
    FRONT / "components" / "landing",
]


def files_of(path):
    if path.is_file():
        return [path]
    if path.is_dir():
        return sorted(p for p in path.rglob("*") if p.is_file())
    return []


def sections(text, key):
    lines = text.splitlines()
    out = []
    inside = False
    for line in lines:
        if re.match(rf"^    {re.escape(key)}: \{{", line):
            inside = True
        elif inside and re.match(r"^ {2,4}[A-Za-z]+: \{", line):
            inside = False
        if inside:
            out.append(line)
    return "\n".join(out)


def english_route(path):
    match = re.search(rf"\{{ fr: '{re.escape(path)}', en: '([^']+)'", ROUTES.read_text())
    return match.group(1) if match else None


def text_modules(files):
    found = set()
    for f in files:
        if f.suffix not in (".ts", ".tsx"):
            continue
        for name in TEXT_IMPORT.findall(f.read_text()):
            found.update(c for c in (FRONT / f"{name}.tsx", FRONT / f"{name}.ts") if c.is_file())
    return sorted(found)


def page_files(path):
    if path == "":
        sources = HOME_SOURCES
    else:
        routes = [path, english_route(path)]
        sources = [FRONT / "app" / route.lstrip("/") for route in routes if route]
    files = [f for source in sources for f in files_of(source)]
    if path == "/blog":
        files = [f for f in files if "[slug]" not in f.parts]
    return files + [f for f in text_modules(files) if f not in files]


def page_meta(path):
    match = re.search(rf"^  '{re.escape(path)}': \{{\n.*?^  \}},$", PAGES_META.read_text(), re.M | re.S)
    return match.group(0) if match else ""


def page_hash(path):
    digest = hashlib.sha256()
    for f in page_files(path):
        digest.update(str(f.relative_to(ROOT)).encode())
        digest.update(f.read_bytes())
    if path in SECTIONS:
        digest.update(sections(PAGES_TEXT.read_text(), SECTIONS[path]).encode())
    if path == "/blog":
        for folder in POSTS:
            digest.update("".join(f.name for f in files_of(folder)).encode())
    digest.update(page_meta(path).encode())
    return digest.hexdigest()


def main():
    content = SITEMAP.read_text()
    pattern = re.compile(r"\{ path: '([^']*)', lastModified: '(\d{4}-\d{2}-\d{2})'")
    state = json.loads(STATE.read_text()) if STATE.exists() else None
    today = datetime.now(ZoneInfo("Europe/Paris")).date().isoformat()
    hashes = {}
    changed = []

    def replace(match):
        path, date = match.group(1), match.group(2)
        current = page_hash(path)
        hashes[path or "/"] = current
        if state is not None and state.get(path or "/") != current and date != today:
            changed.append(path or "/")
            return f"{{ path: '{path}', lastModified: '{today}'"
        return match.group(0)

    updated = pattern.sub(replace, content)
    if not hashes:
        sys.exit("Aucune page trouvée dans sitemap.ts")
    SITEMAP.write_text(updated)
    STATE.write_text(json.dumps(hashes, indent=2, sort_keys=True) + "\n")
    print("Pages modifiées : " + (", ".join(changed) if changed else "aucune"))


if __name__ == "__main__":
    main()
