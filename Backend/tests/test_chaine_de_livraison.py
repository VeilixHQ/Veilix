import json
import re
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


EMPREINTE = re.compile(r"@sha256:[0-9a-f]{64}$")


def _references_d_images():
    fichiers = [DEPOT / "docker-compose.yml", *sorted((DEPOT / "deploy").glob("*/compose.yml")), *_workflows()]
    for fichier in fichiers:
        for numero, ligne in enumerate(fichier.read_text().splitlines(), 1):
            correspondance = re.match(r"\s*image:\s*(\S+)", ligne)
            if correspondance:
                yield f"{fichier.relative_to(DEPOT)}:{numero}", correspondance.group(1)
    for dockerfile in [DEPOT / "Backend" / "docker" / "Dockerfile", DEPOT / "veilix-frontend" / "Dockerfile"]:
        for numero, ligne in enumerate(dockerfile.read_text().splitlines(), 1):
            correspondance = re.match(r"FROM\s+(\S+)", ligne)
            if correspondance:
                yield f"{dockerfile.relative_to(DEPOT)}:{numero}", correspondance.group(1)


def test_chaque_image_docker_est_epinglee_par_empreinte():
    references = list(_references_d_images())
    assert len(references) >= 8
    assert [emplacement for emplacement, image in references if not EMPREINTE.search(image)] == []


def test_chaque_action_github_est_epinglee_par_commit():
    fautives = [
        f"{workflow.name}:{numero}"
        for workflow in _workflows()
        for numero, ligne in enumerate(workflow.read_text().splitlines(), 1)
        if (action := re.search(r"uses:\s*(\S+)", ligne)) and not action.group(1).startswith("./") and not re.search(r"@[0-9a-f]{40}$", action.group(1))
    ]
    assert fautives == []


def test_les_scripts_de_deploiement_ne_nomment_aucune_image_par_etiquette_mobile():
    fautifs = [
        f"{script.relative_to(DEPOT)}:{numero}"
        for script in sorted((DEPOT / "deploy").rglob("*.sh"))
        for numero, ligne in enumerate(script.read_text().splitlines(), 1)
        if re.search(r"\b(postgres|caddy|python|node):[0-9][\w.-]*(?!\S*@sha256:)", ligne) or re.search(r"docker pull|build --pull", ligne)
    ]
    assert fautifs == []


def test_les_empreintes_sont_tenues_a_jour_par_des_demandes_de_fusion_relues():
    configuration = (DEPOT / ".github" / "dependabot.yml").read_text()
    for ecosysteme in ("github-actions", "docker", "docker-compose"):
        assert f"package-ecosystem: {ecosysteme}\n" in configuration


def _exigences(fichier):
    logique = (DEPOT / "Backend" / fichier).read_text().replace("\\\n", " ")
    return [ligne.strip() for ligne in logique.splitlines() if ligne.strip() and not ligne.strip().startswith(("#", "-"))]


def test_chaque_dependance_python_porte_son_empreinte():
    for fichier in ("requirements.txt", "requirements-dev.txt"):
        exigences = _exigences(fichier)
        assert len(exigences) >= 20
        assert [e.split()[0] for e in exigences if "==" not in e or "--hash=sha256:" not in e] == []


def test_les_dependances_python_sont_installees_en_verifiant_les_empreintes():
    dockerfile = (DEPOT / "Backend" / "docker" / "Dockerfile").read_text()
    integration = (DEPOT / ".github" / "workflows" / "tests.yml").read_text()
    assert re.search(r"pip install --require-hashes .*-r requirements\.txt", dockerfile)
    assert re.search(r"pip install --require-hashes .*-r requirements-dev\.txt", integration)
    assert "package-ecosystem: pip\n" in (DEPOT / ".github" / "dependabot.yml").read_text()


def test_l_environnement_local_n_est_publie_que_sur_la_boucle_locale_et_suit_le_fichier_env():
    compose = (DEPOT / "docker-compose.yml").read_text()
    ports = re.findall(r'^\s*-\s*"([^"]+)"\s*$', compose, re.MULTILINE)
    assert ports and all(port.startswith("127.0.0.1:") for port in ports)
    assert "APP_ENV: ${APP_ENV:-development}" in compose
    assert "${POSTGRES_PASSWORD:-" not in compose
    assert re.search(r"^POSTGRES_PASSWORD=$", (DEPOT / ".env.example").read_text(), re.MULTILINE)


def _service(compose, nom):
    bloc = re.search(rf"^  {nom}:\n((?:    .*\n|\n)+)", compose, re.MULTILINE)
    assert bloc, nom
    return bloc.group(1)


def test_le_code_servi_par_le_site_n_est_pas_modifiable_par_le_processus_next():
    dockerfile = (DEPOT / "veilix-frontend" / "Dockerfile").read_text()
    etape_finale = dockerfile.rsplit("\nFROM ", 1)[1]
    assert "--chown" not in etape_finale
    assert "/app/.next/standalone" in etape_finale
    assert 'CMD ["node", "server.js"]' in etape_finale
    assert re.search(r'output:\s*"standalone"', (DEPOT / "veilix-frontend" / "next.config.ts").read_text())
    exclusions = (DEPOT / "veilix-frontend" / ".dockerignore").read_text().split()
    assert {"tests", "test-results", "playwright-report"} <= set(exclusions)
    web = _service((DEPOT / "deploy" / "app" / "compose.yml").read_text(), "web")
    assert "read_only: true" in web
    assert "/app/.next/cache" in web


def test_les_pieces_jointes_mises_en_attente_par_l_api_restent_en_memoire():
    api = _service((DEPOT / "deploy" / "app" / "compose.yml").read_text(), "api")
    assert re.search(r"^\s*-\s*/tmp:size=\d+m", api, re.MULTILINE)
    assert "TMPDIR" not in (DEPOT / "Backend" / "docker" / "Dockerfile").read_text()


def test_aucun_serveur_mcp_distant_n_est_declare_dans_le_depot():
    declarations = [DEPOT / ".mcp.json", *(DEPOT / ".claude").glob("*.json")]
    distants = [
        f"{fichier.name}:{nom}"
        for fichier in declarations
        if fichier.exists()
        for nom, serveur in json.loads(fichier.read_text()).get("mcpServers", {}).items()
        if serveur.get("type") in ("http", "sse") or "url" in serveur
    ]
    assert distants == []


def _reglages(fichier):
    return dict(
        ligne.split("=", 1)
        for ligne in (DEPOT / "deploy" / "host" / fichier).read_text().splitlines()
        if "=" in ligne and not ligne.startswith(("#", "["))
    )


def test_docker_ne_publie_par_defaut_que_sur_la_boucle_locale():
    assert json.loads((DEPOT / "deploy" / "host" / "daemon.json").read_text()).get("ip") == "127.0.0.1"


def test_le_pare_feu_se_charge_avant_le_reseau_sans_cycle_au_demarrage():
    unite = _reglages("veilix-firewall.service")
    assert unite.get("DefaultDependencies") == "no"
    assert "network-pre.target" in unite.get("Before", "").split()
    assert "shutdown.target" in unite.get("Conflicts", "").split()
    assert "sysinit.target" not in unite.get("After", "")


def test_le_journal_systeme_survit_au_redemarrage_pour_une_duree_courte():
    journal = _reglages("journald.conf")
    assert journal.get("Storage") == "persistent"
    assert re.fullmatch(r"([1-9]|1[0-4])day", journal.get("MaxRetentionSec", ""))
    assert journal.get("SystemMaxUse")
    assert journal.get("ForwardToSyslog") == "no"


def _plan_stalwart():
    lignes = (DEPOT / "deploy" / "mail" / "plan.ndjson").read_text().splitlines()
    return [json.loads(re.sub(r"\$\{[A-Z_]+\}", "1", ligne)) for ligne in lignes if ligne.strip()]


def test_la_file_de_stalwart_expire_en_deux_jours():
    plannings = [operation for operation in _plan_stalwart() if operation["object"] == "MtaDeliverySchedule"]
    assert len(plannings) == 1 and plannings[0]["@type"] == "upsert" and plannings[0]["matchOn"] == ["name"]
    expirations = {valeur["name"]: valeur["expiry"] for valeur in plannings[0]["value"].values()}
    assert expirations == {nom: {"@type": "Ttl", "expire": 2 * 24 * 3600 * 1000} for nom in ("local", "remote")}
