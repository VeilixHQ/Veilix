import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

RACINE = Path(__file__).resolve().parents[3]
SCRIPT = RACINE / ".claude/skills/controle-qualite/scripts/verifier.sh"


class VerifierSansDependances(unittest.TestCase):
    def test_arret_sans_node_modules_et_sans_telechargement(self):
        depot = Path(tempfile.mkdtemp(prefix="qualite-"))
        try:
            subprocess.run(["git", "init", "-q"], cwd=depot, check=True)
            scripts = depot / ".claude/skills/controle-qualite/scripts"
            scripts.mkdir(parents=True)
            shutil.copy(SCRIPT, scripts / "verifier.sh")
            (depot / "veilix-frontend").mkdir()
            faux = depot / "faux-bin"
            faux.mkdir()
            temoin = depot / "npx-appele"
            (faux / "npx").write_text(f"#!/bin/sh\ntouch '{temoin}'\nexit 0\n")
            (faux / "npx").chmod(0o755)
            env = {**os.environ, "PATH": f"{faux}:{os.environ['PATH']}"}
            resultat = subprocess.run(["bash", str(scripts / "verifier.sh")], cwd=depot, env=env, capture_output=True, text=True)
            self.assertNotEqual(resultat.returncode, 0)
            self.assertIn("npm ci requis", resultat.stdout + resultat.stderr)
            self.assertFalse(temoin.exists())
        finally:
            shutil.rmtree(depot, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
