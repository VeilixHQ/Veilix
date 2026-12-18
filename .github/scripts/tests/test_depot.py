import re
import subprocess
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]


class FichiersDeTravail(unittest.TestCase):
    def test_rapports_impeccable_ignores(self):
        for chemin in (".impeccable/critique/x.md", ".impeccable/live/sessions/x.json", ".impeccable/config.local.json"):
            resultat = subprocess.run(["git", "check-ignore", "-q", "--no-index", chemin], cwd=RACINE)
            self.assertEqual(resultat.returncode, 0, chemin)

    def test_aucune_adresse_personnelle_dans_les_fichiers_de_travail(self):
        sortie = subprocess.run(["git", "grep", "-hoE", r"[A-Za-z0-9._%+-]+@gmail\.com", "--", ".claude", "docs/superpowers", ".github"], cwd=RACINE, capture_output=True, text=True).stdout
        adresses = set(sortie.split())
        self.assertLessEqual(adresses, {"unknown.13kr@gmail.com"})


if __name__ == "__main__":
    unittest.main()
