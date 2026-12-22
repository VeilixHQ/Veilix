import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILLS = ".claude/skills"
AGENTS = ".claude/agents"
CONFIG = ".github/competences.json"
EXCLUDED_FILES = {"metadata.json"}
EXCLUDED_DIRS = {".git", "__pycache__", "__pypackages__"}
NPX = re.compile(r"\b(?:npx|bunx|pnpm dlx|yarn dlx)\s+((?:-{1,2}[\w-]+\s+)*)([@\w][\w./@-]*)")
VERSION_EXACTE = re.compile(r"^(@[\w.-]+/)?[\w.-]+@\d")


def tracked_files(root, directory):
    output = subprocess.run(
        ["git", "-c", "core.quotePath=false", "ls-files", "-s", "-z", "--", directory],
        cwd=root,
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


def skill_hash(root, name, errors):
    directory = f"{SKILLS}/{name}"
    entries = tracked_files(root, directory)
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
            errors.append(f"{name} : {path} non couvert par l'empreinte du verrou")
            continue
        files.append((relative.encode("utf-8"), normalized((Path(root) / path).read_bytes())))
    files.sort(key=lambda item: item[0])
    digest = hashlib.sha256()
    for relative, content in files:
        digest.update(relative)
        digest.update(b"\0")
        digest.update(str(len(content)).encode())
        digest.update(b"\0")
        digest.update(content)
    return digest.hexdigest()


def fichiers_couverts(root, chemins):
    fichiers = []
    for mode, path in tracked_files(root, ".claude"):
        if any(path.startswith(prefixe) for prefixe in chemins):
            fichiers.append((mode, path))
    return sorted(fichiers, key=lambda item: item[1])


def empreinte_locale(root, chemins):
    digest = hashlib.sha256()
    for mode, path in fichiers_couverts(root, chemins):
        content = normalized((Path(root) / path).read_bytes())
        for part in (mode.encode(), path.encode("utf-8"), str(len(content)).encode()):
            digest.update(part)
            digest.update(b"\0")
        digest.update(content)
    return digest.hexdigest()


def premiers_dossiers(root, directory):
    noms = set()
    for _, path in tracked_files(root, directory):
        reste = path[len(directory) + 1 :]
        if "/" in reste:
            noms.add(reste.split("/", 1)[0])
    return noms


def verifier_verrou_outil(root, skills, errors, messages):
    if not skills:
        errors.append("skills-lock.json ne liste aucun skill")
    for name, entry in sorted(skills.items()):
        if "/" in name or name.startswith("."):
            errors.append(f"nom de skill refusé : {name}")
            continue
        expected = entry.get("computedHash")
        actual = skill_hash(root, name, errors)
        if actual is None:
            continue
        if actual != expected:
            errors.append(f"{name} : empreinte {actual} différente de skills-lock.json ({expected})")
        else:
            messages.append(f"{name} : conforme")


def verifier_verrous_locaux(root, config, errors, messages):
    for name, entry in sorted(config.get("verrouillees", {}).items()):
        chemins = entry.get("chemins") or []
        if not chemins or not fichiers_couverts(root, chemins):
            errors.append(f"{name} : aucun fichier suivi pour {chemins}")
            continue
        actual = empreinte_locale(root, chemins)
        if actual != entry.get("empreinte"):
            errors.append(f"{name} : empreinte {actual} différente de {CONFIG} ({entry.get('empreinte')})")
        else:
            messages.append(f"{name} : conforme")


def verifier_inventaire(root, skills, config, errors):
    connues = set(skills) | set(config.get("maison", [])) | set(config.get("verrouillees", {}))
    for name in sorted(premiers_dossiers(root, SKILLS) - connues):
        errors.append(f"{SKILLS}/{name} : compétence ni verrouillée ni déclarée maison dans {CONFIG}")
    prefixes = [p for entry in config.get("verrouillees", {}).values() for p in entry.get("chemins", [])]
    maison = {f"{AGENTS}/{nom}" for nom in config.get("agents_maison", [])}
    for _, path in tracked_files(root, AGENTS):
        if path not in maison and not any(path.startswith(p) for p in prefixes):
            errors.append(f"{path} : agent ni verrouillé ni déclaré maison dans {CONFIG}")


def verifier_executables(root, config, errors):
    attendus = set(config.get("executables", []))
    reels = {path for mode, path in tracked_files(root, ".claude") if mode == "100755"}
    for path in sorted(reels - attendus):
        errors.append(f"{path} : fichier exécutable non déclaré dans {CONFIG}")
    for path in sorted(attendus - reels):
        errors.append(f"{path} : déclaré exécutable dans {CONFIG} mais ne l'est pas")


def verifier_reglages(root, config, errors):
    reglages = Path(root) / ".claude/settings.json"
    if not reglages.exists():
        return
    try:
        contenu = json.loads(reglages.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        errors.append(".claude/settings.json : JSON invalide")
        return
    variables = contenu.get("env") or {}
    for nom in config.get("variables_interdites", []):
        if nom in variables:
            errors.append(f".claude/settings.json : la variable {nom} remplace le moteur vérifié par empreinte")


def verifier_moteurs(root, config, errors):
    for moteur in config.get("moteurs", []):
        fichier_version = Path(root) / moteur["version"]
        fichier_empreintes = Path(root) / moteur["empreintes"]
        if not fichier_version.exists() or not fichier_empreintes.exists():
            errors.append(f"{moteur['empreintes']} : fichier de version ou d'empreintes absent")
            continue
        version = fichier_version.read_text(encoding="utf-8").strip()
        lignes = [l.split() for l in fichier_empreintes.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")]
        if not lignes:
            errors.append(f"{moteur['empreintes']} : aucune empreinte")
        for champs in lignes:
            if len(champs) != 3 or champs[0] != version or not re.fullmatch(r"[0-9a-f]{64}", champs[2]):
                errors.append(f"{moteur['empreintes']} : ligne « {' '.join(champs)} » sans empreinte valide pour la version {version}")


def verifier_commandes(root, config, errors):
    prefixes = config.get("commandes_epinglees", [])
    locales = set(config.get("commandes_locales", []))
    for mode, path in tracked_files(root, ".claude"):
        if not any(path.startswith(p) for p in prefixes):
            continue
        try:
            texte = (Path(root) / path).read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for numero, ligne in enumerate(texte.splitlines(), 1):
            for options, paquet in NPX.findall(ligne):
                if "--no-install" in options.split() or paquet in locales:
                    continue
                if not VERSION_EXACTE.match(paquet):
                    errors.append(f"{path}:{numero} : commande « {paquet} » lancée sans version exacte")


def verifier(root=ROOT, messages=None):
    root = Path(root)
    messages = [] if messages is None else messages
    lock = json.loads((root / "skills-lock.json").read_text(encoding="utf-8"))
    skills = lock.get("skills") or {}
    config_file = root / CONFIG
    config = json.loads(config_file.read_text(encoding="utf-8")) if config_file.exists() else {}
    errors = []
    verifier_verrou_outil(root, skills, errors, messages)
    verifier_verrous_locaux(root, config, errors, messages)
    verifier_inventaire(root, skills, config, errors)
    verifier_executables(root, config, errors)
    verifier_reglages(root, config, errors)
    verifier_moteurs(root, config, errors)
    verifier_commandes(root, config, errors)
    return errors


def main():
    messages = []
    errors = verifier(ROOT, messages)
    for message in messages:
        print(message)
    for error in errors:
        print(f"ERREUR {error}")
    if errors:
        print("Les skills tiers ne correspondent pas aux verrous. Third-party skills do not match their locks.")
        return 1
    print("Skills tiers conformes aux verrous. Third-party skills match their locks.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
