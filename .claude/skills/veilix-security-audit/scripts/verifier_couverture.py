import json
import re
import sys
from pathlib import Path

DOMAINES_HORS_LECTURE = {"binaires"}


def charger_controles(references: Path, domaine: str) -> list[str]:
    fichier = references / f"{domaine}.md"
    if not fichier.exists():
        return []
    return re.findall(r"^## ([A-Z]+-\d+)", fichier.read_text(), flags=re.M)


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage : python3 -I verifier_couverture.py <dossier_sortie> <dossier_references>", file=sys.stderr)
        return 1
    sortie = Path(sys.argv[1])
    references = Path(sys.argv[2])

    attendus: dict[str, str] = {}
    lignes_invalides: list[str] = []
    for numero, ligne in enumerate((sortie / "inventaire.tsv").read_text().splitlines(), 1):
        if "\t" not in ligne:
            lignes_invalides.append(f"inventaire.tsv ligne {numero}")
            continue
        domaine, chemin = ligne.split("\t", 1)
        if domaine not in DOMAINES_HORS_LECTURE:
            attendus[chemin] = domaine

    lus: set[str] = set()
    controles_traites: dict[str, set[str]] = {}
    controles_appliques: dict[str, set[str]] = {}
    lots_invalides: list[str] = []
    for fichier in sorted((sortie / "constats").glob("*.json")):
        try:
            lot = json.loads(fichier.read_text())
        except json.JSONDecodeError as e:
            lots_invalides.append(f"{fichier.name} : JSON invalide ({e})")
            continue
        if not isinstance(lot, dict):
            lots_invalides.append(f"{fichier.name} : un objet JSON est attendu")
            continue
        fichiers_lus = lot.get("fichiers_lus", [])
        if not isinstance(fichiers_lus, list) or not all(isinstance(f, str) for f in fichiers_lus):
            lots_invalides.append(f"{fichier.name} : fichiers_lus doit être une liste de chemins")
            fichiers_lus = []
        lus.update(fichiers_lus)
        domaine = lot.get("domaine", "")
        brut = lot.get("controles", [])
        if isinstance(brut, dict):
            brut = [{"id": k, **(v if isinstance(v, dict) else {"resultat": v})} for k, v in brut.items()]
        if not isinstance(brut, list):
            lots_invalides.append(f"{fichier.name} : controles doit être une liste")
            brut = []
        for c in brut:
            if not isinstance(c, dict):
                lots_invalides.append(f"{fichier.name} : contrôle illisible")
                continue
            resultat = str(c.get("resultat") or c.get("verdict") or "").strip().lower()
            if resultat in {"conforme", "constat", "non applicable"}:
                controles_traites.setdefault(domaine, set()).add(c.get("id", ""))
            if resultat in {"conforme", "constat"}:
                controles_appliques.setdefault(domaine, set()).add(c.get("id", ""))
        for k in ("constats", "controles", "fichiers_lus"):
            if k not in lot:
                lots_invalides.append(f"{fichier.name} : champ {k} absent")

    manquants = sorted(set(attendus) - lus)
    controles_manquants = []
    for domaine in sorted(set(attendus.values())):
        for cid in charger_controles(references, domaine):
            if cid not in controles_traites.get(domaine, set()):
                controles_manquants.append(f"{domaine} {cid}")
            elif cid not in controles_appliques.get(domaine, set()):
                controles_manquants.append(f"{domaine} {cid} (non applicable dans tous les lots : jamais appliqué)")

    total = len(attendus)
    print(f"Fichiers à lire : {total}")
    print(f"Fichiers lus : {total - len(manquants)}")
    print(f"Fichiers non lus : {len(manquants)}")
    for m in manquants:
        print(f"  NON LU\t{attendus[m]}\t{m}")
    print(f"Contrôles sans verdict : {len(controles_manquants)}")
    for c in controles_manquants:
        print(f"  SANS VERDICT\t{c}")
    for l in lots_invalides:
        print(f"  LOT INVALIDE\t{l}")
    for l in lignes_invalides:
        print(f"  LIGNE INVALIDE\t{l}")

    (sortie / "couverture-finale.json").write_text(json.dumps({
        "fichiers_a_lire": total,
        "fichiers_non_lus": manquants,
        "controles_sans_verdict": controles_manquants,
        "lots_invalides": lots_invalides,
        "lignes_invalides": lignes_invalides,
    }, indent=2, ensure_ascii=False))

    return 4 if manquants or controles_manquants or lots_invalides or lignes_invalides else 0


if __name__ == "__main__":
    sys.exit(main())
