import os
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "surveillance.sh"


class ServeurSmtp:
    def __init__(self, certificat, cle, port=0):
        self.ecoute = socket.create_server(("127.0.0.1", port))
        self.port = self.ecoute.getsockname()[1]
        self.certificat, self.cle = certificat, cle
        threading.Thread(target=self.servir, daemon=True).start()

    def servir(self):
        contexte = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        if self.certificat:
            contexte.load_cert_chain(self.certificat, self.cle)
        while True:
            try:
                connexion, _ = self.ecoute.accept()
            except OSError:
                return
            try:
                connexion.settimeout(5)
                connexion.sendall(b"220 essai\r\n")
                while True:
                    ligne = connexion.recv(1024).upper()
                    if not ligne:
                        break
                    if ligne.startswith(b"STARTTLS"):
                        connexion.sendall(b"220 pret\r\n")
                        connexion = contexte.wrap_socket(connexion, server_side=True)
                        connexion.recv(1024)
                        break
                    connexion.sendall(b"250-essai\r\n250 STARTTLS\r\n")
            except OSError:
                pass
            finally:
                connexion.close()

    def fermer(self):
        self.ecoute.close()


class Surveillance(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="surveillance-"))
        libre = socket.create_server(("127.0.0.1", 0))
        self.port_ferme = libre.getsockname()[1]
        libre.close()
        self.serveurs = []

    def tearDown(self):
        for serveur in self.serveurs:
            serveur.fermer()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def serveur(self, jours=None):
        certificat = cle = None
        if jours is not None:
            certificat, cle = self.tmp / "cert.pem", self.tmp / "cle.pem"
            subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", str(jours), "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", cle, "-out", certificat], check=True, capture_output=True)
        serveur = ServeurSmtp(certificat, cle)
        self.serveurs.append(serveur)
        return serveur.port

    def lancer(self, port, temoins, mx="localhost", attente=0):
        env = {**os.environ, "SITES": " ", "MX": mx, "PORT_SMTP": str(port), "ATTENTE_SMTP": str(attente), "TEMOINS_SMTP": temoins, "CAFILE": str(self.tmp / "cert.pem")}
        resultat = subprocess.run(["bash", str(SCRIPT)], env=env, capture_output=True, text=True)
        return resultat.returncode, resultat.stdout + resultat.stderr

    def test_serveur_injoignable_alors_que_le_port_sortant_est_ouvert(self):
        code, sortie = self.lancer(self.port_ferme, f"localhost:{self.serveur()}")
        self.assertEqual(code, 1, sortie)
        self.assertIn("::error::", sortie)
        self.assertIn("injoignable", sortie)

    def test_port_sortant_ferme_sur_le_runner(self):
        code, sortie = self.lancer(self.port_ferme, f"localhost:{self.port_ferme}")
        self.assertEqual(code, 0, sortie)
        self.assertIn("::warning::", sortie)
        self.assertIn("contrôle impossible", sortie)
        self.assertIn("NON VÉRIFIÉ", sortie)
        self.assertNotIn("Tous les contrôles sont passés", sortie)

    def test_serveur_qui_redemarre(self):
        serveur = []

        def demarrer():
            serveur.append(ServeurSmtp(self.tmp / "cert.pem", self.tmp / "cle.pem", self.port_ferme))
            self.serveurs.append(serveur[0])

        temoin = self.serveur(jours=90)
        minuterie = threading.Timer(1, demarrer)
        minuterie.start()
        code, sortie = self.lancer(self.port_ferme, f"localhost:{temoin}", attente=4)
        minuterie.join()
        self.assertEqual(code, 0, sortie)
        self.assertIn("Tous les contrôles sont passés", sortie)

    def test_nom_du_serveur_introuvable(self):
        code, sortie = self.lancer(self.port_ferme, f"localhost:{self.port_ferme}", mx="mx.exemple.invalid")
        self.assertEqual(code, 1, sortie)
        self.assertIn("nom introuvable", sortie)

    def test_certificat_valide(self):
        code, sortie = self.lancer(self.serveur(jours=90), "")
        self.assertEqual(code, 0, sortie)
        self.assertIn("Tous les contrôles sont passés", sortie)

    def test_certificat_bientot_expire(self):
        code, sortie = self.lancer(self.serveur(jours=3), "")
        self.assertEqual(code, 1, sortie)
        self.assertIn("expire", sortie)


if __name__ == "__main__":
    unittest.main()
