import shutil
import subprocess
from pathlib import Path

import pytest

DEPOT = Path(__file__).resolve().parents[2]

pytestmark = pytest.mark.skipif(not (DEPOT / ".git").exists() or shutil.which("git") is None, reason="dépôt git complet requis")


def _git(*args, cwd=DEPOT, check=True):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=check)


def _ignores_versionnes(tmp_path):
    depot_vierge = tmp_path / "clone"
    depot_vierge.mkdir()
    _git("init", "-q", cwd=depot_vierge)
    for fichier in _git("ls-files", "*.gitignore", ".gitignore").stdout.split():
        cible = depot_vierge / fichier
        cible.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(DEPOT / fichier, cible)
    return depot_vierge


def _chemins_ignores(depot_vierge, chemins):
    resultat = subprocess.run(
        ["git", "check-ignore", "--no-index", "--stdin"], cwd=depot_vierge, input="\n".join(chemins) + "\n", capture_output=True, text=True
    )
    return set(resultat.stdout.split())


def test_les_cles_sauvegardes_et_fichiers_d_environnement_sont_ignores_dans_un_clone_neuf(tmp_path):
    depot_vierge = _ignores_versionnes(tmp_path)
    sensibles = [
        ".cle-sauvegarde-a-garder/acces-serveur/id_veilix",
        ".cle-sauvegarde-a-garder/staging-acces.txt",
        "deploy/backup/veilix-backup.key",
        "deploy/backup/veilix-prod-db-3.age",
        "deploy/app/prod.env",
        "veilix-backup.key",
        "serveur.pem",
        "id_ed25519",
        "id_rsa",
        "dump.sql",
        "base.sql.gz",
        "veilix.dump",
        ".env.production",
        "restauration.env",
    ]
    assert _chemins_ignores(depot_vierge, sensibles) == set(sensibles)


def test_aucun_fichier_versionne_n_est_masque_par_les_regles_d_exclusion(tmp_path):
    depot_vierge = _ignores_versionnes(tmp_path)
    suivis = _git("ls-files").stdout.splitlines()
    assert _chemins_ignores(depot_vierge, suivis) == set()


def _workflows():
    return sorted((DEPOT / ".github" / "workflows").glob("*.yml"))


def _etapes_checkout(contenu):
    lignes = contenu.splitlines()
    for numero, ligne in enumerate(lignes):
        if "uses: actions/checkout@" not in ligne:
            continue
        retrait = len(ligne) - len(ligne.lstrip(" -"))
        bloc = []
        for suite in lignes[numero + 1:]:
            if suite.strip() and len(suite) - len(suite.lstrip(" ")) < retrait:
                break
            if suite.lstrip().startswith("- "):
                break
            bloc.append(suite.strip())
        yield numero + 1, bloc


def test_aucun_checkout_ne_laisse_le_jeton_dans_la_configuration_git():
    fautifs = [
        f"{workflow.name}:{numero}"
        for workflow in _workflows()
        for numero, bloc in _etapes_checkout(workflow.read_text())
        if "persist-credentials: false" not in bloc
    ]
    assert fautifs == []
