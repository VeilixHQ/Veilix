import json
import os
import shutil
import signal
import subprocess
import tempfile
import time
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]
SCRIPTS = RACINE / ".claude/skills/veilix-security-audit/scripts"
OUTILS = ("semgrep", "bandit", "pip-audit", "zizmor", "detect-secrets")


def depot(dossier):
    subprocess.run(["git", "init", "-q"], cwd=dossier, check=True)
    (dossier / "Backend").mkdir()
    (dossier / "Backend/requirements.txt").write_text("fastapi==1.0 \\\n    --hash=sha256:" + "a" * 64 + "\n")
    (dossier / "Backend/requirements-dev.txt").write_text("pytest==1.0 \\\n    --hash=sha256:" + "b" * 64 + "\n")
    (dossier / "README.md").write_text("Projet\n")
    subprocess.run(["git", "add", "-A"], cwd=dossier, check=True)
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "depart"], cwd=dossier, check=True)


class Outils(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="audit-"))
        self.depot = self.tmp / "depot"
        self.depot.mkdir()
        depot(self.depot)
        self.sortie = self.tmp / "sortie'; touch \"$TEMOIN\"; echo '"
        self.temoin = self.tmp / "temoin"
        venv = self.sortie / "venv/bin"
        venv.mkdir(parents=True)
        for outil in OUTILS:
            script = venv / outil
            if outil == "detect-secrets":
                script.write_text("#!/bin/sh\necho '{\"results\": {}}'\n")
            else:
                script.write_text("#!/bin/sh\nexit 0\n")
            script.chmod(0o755)
        faux = self.tmp / "faux-bin"
        faux.mkdir()
        (faux / "npm").write_text("#!/bin/sh\necho '{}'\n")
        (faux / "npm").chmod(0o755)
        self.env = {**os.environ, "PATH": f"{faux}:{os.environ['PATH']}", "TEMOIN": str(self.temoin)}

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def lancer(self):
        return subprocess.run(["bash", str(SCRIPTS / "outils.sh"), str(self.sortie)], cwd=self.depot, env=self.env, capture_output=True, text=True)

    def test_chemin_de_sortie_avec_apostrophe_sans_execution(self):
        resultat = self.lancer()
        self.assertEqual(resultat.returncode, 0, resultat.stderr)
        self.assertFalse(self.temoin.exists())

    def test_historique_supprime_et_sorties_privees(self):
        self.lancer()
        outils = self.sortie / "outils"
        self.assertFalse((outils / "historique.patch").exists())
        for fichier in outils.iterdir():
            self.assertEqual(fichier.stat().st_mode & 0o077, 0, fichier.name)

    def test_historique_supprime_apres_une_interruption(self):
        outil = self.sortie / "venv/bin/detect-secrets"
        outil.write_text("#!/bin/sh\nif [ -f historique.patch ]; then sleep 5; fi\necho '{\"results\": {}}'\n")
        historique = self.sortie / "outils/historique.patch"
        for envoi in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            with self.subTest(envoi.name):
                processus = subprocess.Popen(["bash", str(SCRIPTS / "outils.sh"), str(self.sortie)], cwd=self.depot, env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                limite = time.monotonic() + 20
                while not (historique.exists() and historique.stat().st_size) and time.monotonic() < limite:
                    time.sleep(0.02)
                self.assertTrue(historique.exists())
                time.sleep(0.5)
                os.killpg(processus.pid, envoi)
                processus.wait(timeout=20)
                self.assertFalse(historique.exists())


class Inventaire(unittest.TestCase):
    def test_deploiement_et_verrou_ranges_dans_infra_ci(self):
        tmp = Path(tempfile.mkdtemp(prefix="inventaire-"))
        try:
            d = tmp / "depot"
            d.mkdir()
            depot(d)
            (d / "deploy/host").mkdir(parents=True)
            for chemin in ("deploy/README.md", "deploy/backup.env.example", "deploy/host/sante.sh", "skills-lock.json"):
                (d / chemin).write_text("x\n")
            subprocess.run(["git", "add", "-A"], cwd=d, check=True)
            resultat = subprocess.run(["bash", str(SCRIPTS / "inventaire.sh"), str(tmp / "sortie")], cwd=d, capture_output=True, text=True)
            self.assertEqual(resultat.returncode, 0, resultat.stdout + resultat.stderr)
            infra = (tmp / "sortie/domaines/infra-ci.txt").read_text().splitlines()
            self.assertEqual(sorted(infra), ["deploy/README.md", "deploy/host/sante.sh", "skills-lock.json"])
            self.assertIn("deploy/backup.env.example", (tmp / "sortie/domaines/dependances-secrets.txt").read_text().splitlines())
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_nom_de_fichier_avec_retour_a_la_ligne_refuse(self):
        tmp = Path(tempfile.mkdtemp(prefix="inventaire-"))
        try:
            d = tmp / "depot"
            d.mkdir()
            depot(d)
            (d / "a\nb.md").write_text("x\n")
            subprocess.run(["git", "add", "-A"], cwd=d, check=True)
            resultat = subprocess.run(["bash", str(SCRIPTS / "inventaire.sh"), str(tmp / "sortie")], cwd=d, capture_output=True, text=True)
            self.assertEqual(resultat.returncode, 2, resultat.stdout + resultat.stderr)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_binaire_classe_par_contenu(self):
        tmp = Path(tempfile.mkdtemp(prefix="inventaire-"))
        try:
            d = tmp / "depot"
            d.mkdir()
            depot(d)
            (d / "notes.png").write_text("texte lisible\n")
            (d / "image.md").write_bytes(b"\x89PNG\r\n\x1a\n\x00\x00")
            subprocess.run(["git", "add", "-A"], cwd=d, check=True)
            subprocess.run(["bash", str(SCRIPTS / "inventaire.sh"), str(tmp / "sortie")], cwd=d, capture_output=True, text=True)
            inventaire = (tmp / "sortie/inventaire.tsv").read_text()
            self.assertIn("binaires\timage.md", inventaire)
            self.assertNotIn("binaires\tnotes.png", inventaire)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class Couverture(unittest.TestCase):
    def verifier(self, inventaire, lot):
        tmp = Path(tempfile.mkdtemp(prefix="couverture-"))
        try:
            (tmp / "constats").mkdir()
            (tmp / "references").mkdir()
            (tmp / "inventaire.tsv").write_text(inventaire)
            (tmp / "constats/lot.json").write_text(json.dumps(lot))
            resultat = subprocess.run(["python3", "-I", str(SCRIPTS / "verifier_couverture.py"), str(tmp), str(tmp / "references")], capture_output=True, text=True)
            return resultat.returncode, resultat.stdout + resultat.stderr
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_ligne_sans_tabulation(self):
        code, sortie = self.verifier("frontend\ta\nb\n", {"constats": [], "controles": [], "fichiers_lus": ["a"]})
        self.assertEqual(code, 4, sortie)
        self.assertNotIn("Traceback", sortie)
        self.assertIn("LIGNE INVALIDE", sortie)

    def test_fichiers_lus_en_chaine(self):
        code, sortie = self.verifier("frontend\ta\n", {"constats": [], "controles": [], "fichiers_lus": "a"})
        self.assertEqual(code, 4, sortie)
        self.assertIn("fichiers_lus", sortie)
