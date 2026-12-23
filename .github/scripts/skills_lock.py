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
REGLAGES = ".claude/settings.json"
VARIABLES_AUTORISEES = {"IMPECCABLE_NO_TELEMETRY": "1"}
OPTIONS = r"(?:\s+--?[\w-]+(?:=\S+)?)*"
LANCEUR = re.compile(
    r"\b(npx|pnpx|bunx|npm" + OPTIONS + r"\s+(?:exec|x|create|init)|pnpm" + OPTIONS + r"\s+(?:dlx|create)|yarn" + OPTIONS + r"\s+(?:dlx|create)|bun" + OPTIONS
    + r"\s+(?:x|create))(?:\.cmd)?(?:[\"']\s*,?|(?=[\s`]|$))([^`;|&)]*)"
)
MOTS_DE_LIAISON = {"et", "ou", "pour", "puis"}
SEPARATEURS = re.compile(r"[\s\"',\[\]]+")
PAQUET = re.compile(r"[@$\w][\w./:{}$@^~*+-]*")
SUITE_DE_LIGNE = re.compile(r"\\\r?\n")
DOSSIERS_D_OUTILS = {".claude", ".claude-plugin", ".cursor", ".vscode"}
HOOKS = re.compile(r"[\"']?\bhooks\b[\"']?\s*:", re.IGNORECASE)
VERSION_EXACTE = re.compile(r"(@[\w.-]+/)?[\w.-]+@\d+\.\d+\.\d+(?:[-+][\w.+-]+)?")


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


def verifier_emplacements(root, errors):
    for mode, path in tracked_files(root, "."):
        parties = path.split("/")
        minuscules = [partie.lower() for partie in parties]
        if not DOSSIERS_D_OUTILS.intersection(minuscules[:-1]) and minuscules[-1] not in (".mcp.json", ".claude", ".cursor", ".vscode"):
            continue
        if path == REGLAGES:
            if mode not in ("100644", "100755"):
                errors.append(f"{REGLAGES} : n'est pas un fichier ordinaire (mode {mode})")
            continue
        admis = path.startswith(f"{SKILLS}/") and len(parties) > 3 or path.startswith(f"{AGENTS}/")
        if not admis or DOSSIERS_D_OUTILS.intersection(minuscules[1:]) or minuscules[-1] == ".mcp.json":
            errors.append(f"{path} : emplacement non autorisé, seuls {REGLAGES}, {SKILLS}/ et {AGENTS}/ sont admis")


def verifier_reglages(root, config, errors):
    reglages = Path(root) / REGLAGES
    if not reglages.exists():
        return
    try:
        contenu = json.loads(reglages.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        errors.append(".claude/settings.json : JSON invalide")
        return
    variables = contenu.get("env", {}) if isinstance(contenu, dict) else None
    if not isinstance(variables, dict):
        errors.append(f"{REGLAGES} : forme inattendue")
        return
    for cle in sorted(set(contenu) - {"env"}):
        errors.append(f"{REGLAGES} : réglage « {cle} » non autorisé")
    for nom, valeur in sorted(variables.items()):
        if nom in config.get("variables_interdites", []):
            errors.append(f"{REGLAGES} : la variable {nom} remplace le moteur vérifié par empreinte")
        elif VARIABLES_AUTORISEES.get(nom) != valeur:
            errors.append(f"{REGLAGES} : variable « {nom} » non autorisée ou de valeur inattendue")


def verifier_en_tetes(root, errors):
    for _, path in tracked_files(root, ".claude"):
        if not path.lower().endswith(".md"):
            continue
        texte = (Path(root) / path).read_text(encoding="utf-8-sig", errors="replace")
        entete = re.match(r"\s*---[ \t]*\r?\n(.*?)(?:\r?\n---|\Z)", texte, re.DOTALL)
        if entete and HOOKS.search(entete[1]):
            errors.append(f"{path} : l'en-tête déclare des hooks, non autorisés")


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


def paquets_lances(ligne):
    paquets = []
    for appel in LANCEUR.finditer(ligne):
        reste = appel[2]
        dans_une_phrase = ligne[: appel.start()].rstrip(" ")[-1:].isalpha()
        mots = [mot for mot in SEPARATEURS.split(reste) if mot and mot not in ("args", ":")]
        demandes, lance = [], None
        while mots:
            mot = mots.pop(0)
            nom, egal, valeur = mot.partition("=")
            if mot == "--no-install":
                demandes, lance = [], None
                break
            if nom in ("--package", "-p"):
                demandes.append(valeur if egal else mots.pop(0) if mots else "")
            elif nom in ("--call", "-c"):
                lance = valeur if egal else mots.pop(0) if mots else ""
                break
            elif not mot.startswith("-"):
                lance = mot
                break
        if dans_une_phrase and lance in MOTS_DE_LIAISON:
            continue
        for candidat in demandes or [lance or ""]:
            trouve = PAQUET.match(candidat.strip("\\"))
            if trouve:
                paquets.append(trouve[0].rstrip("."))
    return paquets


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
        texte = SUITE_DE_LIGNE.sub(lambda _: " \x00", texte)
        numero = 0
        for ligne in texte.split("\n"):
            numero += 1
            suites = ligne.count("\x00")
            ligne = ligne.replace("\x00", "")
            for paquet in paquets_lances(ligne):
                if paquet not in locales and not VERSION_EXACTE.fullmatch(paquet):
                    errors.append(f"{path}:{numero} : commande « {paquet} » lancée sans version exacte")
            numero += suites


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
    verifier_emplacements(root, errors)
    verifier_reglages(root, config, errors)
    verifier_en_tetes(root, errors)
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
