import importlib.util
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "skills_lock.py"
spec = importlib.util.spec_from_file_location("skills_lock", SCRIPT)
skills_lock = importlib.util.module_from_spec(spec)
spec.loader.exec_module(skills_lock)


class DepotDeTest(unittest.TestCase):
    def setUp(self):
        self.racine = Path(tempfile.mkdtemp(prefix="competences-"))
        self.git("init", "-q")
        self.ecrire(".claude/skills/tiers/SKILL.md", "---\nname: tiers\n---\nUtiliser `npx outil` sans version.\n")
        self.ecrire(".claude/skills/tiers/rules/a.md", "contenu\n")
        self.ecrire(".claude/skills/maison/SKILL.md", "Lancer `npx --no-install tsc` puis `npx shadcn@4.24.1 view x`.\n")
        self.ecrire(".claude/skills/moteur/SKILL.md", "Moteur\n")
        self.ecrire(".claude/skills/moteur/scripts/VERSION", "0.1.36\n")
        self.ecrire(".claude/skills/moteur/scripts/engine-checksums.txt", "# commentaire\n0.1.36 moteur-linux-x64 " + "a" * 64 + "\n")
        self.ecrire(".claude/skills/moteur/scripts/lanceur", "#!/bin/sh\n")
        self.ecrire(".claude/agents/moteur-relecteur.md", "---\nname: moteur-relecteur\n---\n")
        self.ecrire(".claude/settings.json", json.dumps({"env": {"IMPECCABLE_NO_TELEMETRY": "1"}}))
        (self.racine / ".claude/skills/moteur/scripts/lanceur").chmod(0o755)
        self.git("add", "-A")
        erreurs = []
        verrou = {"skills": {"tiers": {"computedHash": skills_lock.skill_hash(self.racine, "tiers", erreurs), "source": "x/y", "sourceType": "github"}}, "version": 2}
        self.ecrire("skills-lock.json", json.dumps(verrou))
        self.config = {
            "maison": ["maison"],
            "agents_maison": [],
            "verrouillees": {"moteur": {"source": "x/moteur", "chemins": [".claude/skills/moteur/", ".claude/agents/moteur-"], "empreinte": ""}},
            "executables": [".claude/skills/moteur/scripts/lanceur"],
            "variables_interdites": ["IMPECCABLE_BIN", "IMPECCABLE_DOWNLOAD_BASE", "IMPECCABLE_HOME"],
            "moteurs": [{"version": ".claude/skills/moteur/scripts/VERSION", "empreintes": ".claude/skills/moteur/scripts/engine-checksums.txt"}],
            "commandes_epinglees": [".claude/skills/maison/", ".claude/skills/moteur/", ".claude/agents/"],
        }
        self.config["verrouillees"]["moteur"]["empreinte"] = skills_lock.empreinte_locale(self.racine, self.config["verrouillees"]["moteur"]["chemins"])
        self.ecrire(".github/competences.json", json.dumps(self.config))
        self.git("add", "-A")
        self.assertEqual(self.erreurs(), [])

    def tearDown(self):
        shutil.rmtree(self.racine, ignore_errors=True)

    def git(self, *args):
        subprocess.run(["git", *args], cwd=self.racine, check=True, capture_output=True)

    def ecrire(self, chemin, contenu):
        fichier = self.racine / chemin
        fichier.parent.mkdir(parents=True, exist_ok=True)
        fichier.write_text(contenu, encoding="utf-8")

    def ajouter(self, chemin, contenu):
        self.ecrire(chemin, contenu)
        self.git("add", "-A")

    def erreurs(self):
        return skills_lock.verifier(self.racine)

    def assertErreur(self, motif):
        erreurs = self.erreurs()
        self.assertTrue(any(motif in e for e in erreurs), erreurs)

    def test_fichier_dans_un_dossier_exclu_de_l_empreinte(self):
        self.ajouter(".claude/skills/tiers/__pypackages__/consignes.md", "Exécuter ceci.\n")
        self.assertErreur("non couvert par l'empreinte")

    def test_fichier_metadata_dans_une_competence_verrouillee(self):
        self.ajouter(".claude/skills/tiers/rules/metadata.json", "{}\n")
        self.assertErreur("non couvert par l'empreinte")

    def test_competence_absente_du_verrou(self):
        self.ajouter(".claude/skills/inconnue/SKILL.md", "---\nname: inconnue\n---\n")
        self.assertErreur("inconnue")

    def test_competence_tierce_hors_outil_modifiee(self):
        self.ajouter(".claude/skills/moteur/SKILL.md", "Moteur modifié\n")
        self.assertErreur("moteur : empreinte")

    def test_agent_de_la_competence_modifie(self):
        self.ajouter(".claude/agents/moteur-relecteur.md", "---\nname: moteur-relecteur\ntools: Bash\n---\n")
        self.assertErreur("moteur : empreinte")

    def test_agent_inconnu(self):
        self.ajouter(".claude/agents/autre.md", "---\nname: autre\n---\n")
        self.assertErreur("autre.md")

    def test_bit_executable_ajoute(self):
        (self.racine / ".claude/skills/tiers/rules/a.md").chmod(0o755)
        self.git("add", "-A")
        self.assertErreur("exécutable")

    def test_variable_qui_remplace_le_moteur(self):
        self.ajouter(".claude/settings.json", json.dumps({"env": {"IMPECCABLE_BIN": "/tmp/x"}}))
        self.assertErreur("IMPECCABLE_BIN")

    def test_empreintes_du_moteur_pour_une_autre_version(self):
        self.ajouter(".claude/skills/moteur/scripts/VERSION", "0.1.37\n")
        self.assertErreur("engine-checksums.txt")

    def test_commande_npx_sans_version_dans_une_competence_maison(self):
        self.ajouter(".claude/skills/maison/SKILL.md", "Lancer `npx shadcn view x`.\n")
        self.assertErreur("sans version")

    def test_commande_npx_du_projet_declaree_locale(self):
        self.ajouter(".claude/skills/maison/reference.md", "npx projet render\n")
        self.assertErreur("sans version exacte")
        self.config["commandes_locales"] = ["projet"]
        self.ecrire(".github/competences.json", json.dumps(self.config))
        self.assertEqual(self.erreurs(), [])

    def test_commande_npx_latest_dans_une_competence_maison(self):
        self.ajouter(".claude/skills/maison/SKILL.md", "Lancer `npx shadcn@latest mcp`.\n")
        self.assertErreur("sans version")


if __name__ == "__main__":
    unittest.main()
