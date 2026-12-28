import re
import subprocess
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]
DOSSIERS_D_OUTILS = {".claude", ".claude-plugin", ".cursor", ".vscode"}
FICHIERS_D_OUTILS = {".mcp.json", "claude.md", "skills-lock.json"}


def est_un_fichier_d_outil(chemin):
    parties = chemin.lower().split("/")
    return bool(DOSSIERS_D_OUTILS.intersection(parties)) or parties[-1] in FICHIERS_D_OUTILS or chemin.startswith("docs/superpowers/")


class FichiersDeTravail(unittest.TestCase):
    def test_aucun_fichier_d_outil_dans_le_depot(self):
        sortie = subprocess.run(["git", "ls-files", "-z"], cwd=RACINE, capture_output=True, text=True, check=True).stdout
        suivis = [chemin for chemin in sortie.split("\0") if chemin]
        self.assertTrue(suivis)
        self.assertEqual([chemin for chemin in suivis if est_un_fichier_d_outil(chemin)], [])

    def test_fichiers_d_outils_reconnus(self):
        for chemin in (".claude/settings.json", "veilix-frontend/.Claude/skills/x/SKILL.md", "Backend/.mcp.json", ".vscode/tasks.json", "CLAUDE.md", "skills-lock.json", "docs/superpowers/specs/x.md", ".claude"):
            self.assertTrue(est_un_fichier_d_outil(chemin), chemin)
        for chemin in ("README.md", "docs/guide.md", ".github/agent-seo/claude-settings.json"):
            self.assertFalse(est_un_fichier_d_outil(chemin), chemin)

    def test_rapports_impeccable_ignores(self):
        for chemin in (".impeccable/critique/x.md", ".impeccable/live/sessions/x.json", ".impeccable/config.local.json"):
            resultat = subprocess.run(["git", "check-ignore", "-q", "--no-index", chemin], cwd=RACINE)
            self.assertEqual(resultat.returncode, 0, chemin)

    def test_aucune_adresse_personnelle_dans_les_fichiers_de_travail(self):
        sortie = subprocess.run(["git", "grep", "-hoE", r"[A-Za-z0-9._%+-]+@gmail\.com", "--", ".github"], cwd=RACINE, capture_output=True, text=True).stdout
        adresses = set(sortie.split())
        self.assertLessEqual(adresses, {"unknown.13kr@gmail.com"})


if __name__ == "__main__":
    unittest.main()
