import importlib
import logging
import os
import subprocess
import sys

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from tests.conftest import BACKEND

ADRESSE = "camille.secrete@example.com"


def _erreur_d_unicite():
    from app.db.session import engine

    with pytest.raises(IntegrityError) as erreur:
        with engine.begin() as connexion:
            connexion.execute(text("CREATE TEMP TABLE essai_journal (adresse text UNIQUE)"))
            connexion.execute(text("INSERT INTO essai_journal VALUES (:adresse)"), {"adresse": ADRESSE})
            connexion.execute(text("INSERT INTO essai_journal VALUES (:adresse)"), {"adresse": ADRESSE})
    return erreur.value


def test_parametres_sql_absents_du_message_d_erreur():
    from app.db.session import engine

    with pytest.raises(Exception) as erreur:
        with engine.connect() as connexion:
            connexion.execute(text("SELECT :adresse FROM table_inexistante"), {"adresse": ADRESSE})
    assert "[parameters:" not in str(erreur.value)
    assert f"'adresse': '{ADRESSE}'" not in str(erreur.value)


def test_trace_d_une_erreur_sql_journalisee_sans_adresse(caplog):
    importlib.import_module("app.main")
    erreur = _erreur_d_unicite()
    assert ADRESSE in str(erreur.orig)
    caplog.set_level(logging.ERROR)
    logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=erreur)
    try:
        raise RuntimeError("enveloppe") from erreur
    except RuntimeError as enveloppe:
        logging.getLogger("uvicorn.error").error("Exception in ASGI application\n", exc_info=enveloppe)
    assert len(caplog.records) == 2
    assert ADRESSE not in caplog.text
    assert "IntegrityError" in caplog.text


def test_erreur_sql_imprevue_d_une_requete_journalisee_sans_adresse_par_uvicorn():
    script = f"""
import socket, threading, time
import httpx, uvicorn
from sqlalchemy import text
from app.main import app
from app.db.session import engine

@app.get("/essai-erreur-sql")
def essai():
    with engine.begin() as connexion:
        connexion.execute(text("CREATE TEMP TABLE essai_journal (adresse text UNIQUE)"))
        connexion.execute(text("INSERT INTO essai_journal VALUES (:adresse)"), {{"adresse": "{ADRESSE}"}})
        connexion.execute(text("INSERT INTO essai_journal VALUES (:adresse)"), {{"adresse": "{ADRESSE}"}})

prise = socket.socket()
prise.bind(("127.0.0.1", 0))
port = prise.getsockname()[1]
prise.close()
serveur = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port))
fil = threading.Thread(target=serveur.run)
fil.start()
while not serveur.started:
    time.sleep(0.05)
print(httpx.get(f"http://127.0.0.1:{{port}}/essai-erreur-sql").status_code, flush=True)
serveur.should_exit = True
fil.join()
"""
    env = dict(os.environ, BETA_SCHEDULER_ENABLED="false")
    resultat = subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode == 0, resultat.stderr
    assert resultat.stdout.strip().splitlines()[-1] == "500"
    assert "Exception in ASGI application" in resultat.stderr
    assert "IntegrityError" in resultat.stderr
    assert ADRESSE not in resultat.stderr
    assert ADRESSE not in resultat.stdout
