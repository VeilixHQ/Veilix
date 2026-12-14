import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOCK = ROOT / "skills-lock.json"
SKILLS = ".claude/skills"
EXCLUDED_FILES = {"metadata.json"}
EXCLUDED_DIRS = {".git", "__pycache__", "__pypackages__"}


def tracked_files(directory):
    output = subprocess.run(
        ["git", "-c", "core.quotePath=false", "ls-files", "-s", "-z", "--", directory],
        cwd=ROOT,
        check=True,
        capture_output=True,
    ).stdout
    entries = []
    for record in filter(None, output.split(b"\0")):
        meta, path = record.split(b"\t", 1)
        entries.append((meta.split(b" ")[0].decode(), path.decode("utf-8")))
    return entries


def normalized(content):
    if b"\0" in content or b"\r\n" not in content:
        return content
    return content.replace(b"\r\n", b"\n")


def excluded(relative):
    parts = relative.split("/")
    return parts[-1] in EXCLUDED_FILES or any(part in EXCLUDED_DIRS for part in parts[:-1])


def skill_hash(name, errors):
    directory = f"{SKILLS}/{name}"
    entries = tracked_files(directory)
    if not entries:
        errors.append(f"{name} : aucun fichier suivi dans {directory}")
        return None
    files = []
    for mode, path in entries:
        if mode != "100644" and mode != "100755":
            errors.append(f"{name} : {path} n'est pas un fichier ordinaire (mode {mode})")
            continue
        relative = path[len(directory) + 1 :]
        if excluded(relative):
            continue
        files.append((relative.encode("utf-8"), normalized((ROOT / path).read_bytes())))
    files.sort(key=lambda item: item[0])
    digest = hashlib.sha256()
    for relative, content in files:
        digest.update(relative)
        digest.update(b"\0")
        digest.update(str(len(content)).encode())
        digest.update(b"\0")
        digest.update(content)
    return digest.hexdigest()


def main():
    lock = json.loads(LOCK.read_text(encoding="utf-8"))
    skills = lock.get("skills") or {}
    errors = []
    if not skills:
        errors.append("skills-lock.json ne liste aucun skill")
    for name, entry in sorted(skills.items()):
        if "/" in name or name.startswith("."):
            errors.append(f"nom de skill refusé : {name}")
            continue
        expected = entry.get("computedHash")
        actual = skill_hash(name, errors)
        if actual is None:
            continue
        if actual != expected:
            errors.append(f"{name} : empreinte {actual} différente de skills-lock.json ({expected})")
        else:
            print(f"{name} : conforme")
    for error in errors:
        print(f"ERREUR {error}")
    if errors:
        print("Les skills tiers ne correspondent pas à skills-lock.json. Third-party skills do not match skills-lock.json.")
        return 1
    print("Skills tiers conformes à skills-lock.json. Third-party skills match skills-lock.json.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
