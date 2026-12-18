import subprocess
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]


class FichiersDeTravail(unittest.TestCase):
    def test_rapports_impeccable_ignores(self):
        for chemin in (".impeccable/critique/x.md", ".impeccable/live/sessions/x.json", ".impeccable/config.local.json"):
            resultat = subprocess.run(["git", "check-ignore", "-q", "--no-index", chemin], cwd=RACINE)
            self.assertEqual(resultat.returncode, 0, chemin)


if __name__ == "__main__":
    unittest.main()
