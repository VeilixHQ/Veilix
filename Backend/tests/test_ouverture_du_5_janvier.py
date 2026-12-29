import os
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

from app.core import config
from app.core.encryption import hash_email
from app.core.envelope import seal_service
from app.models.access_code import AccessCode
from app.models.beta import BetaSignup
from app.models.key import Key
from app.services import beta_service, launch_service
from tests.conftest import entetes, inscrire, nouvelle_cle
from tests.outils_paiement import abonner
from tests.test_liste_lancement import inscrire_et_confirmer

RACINE = Path(__file__).resolve().parents[1]
MINUIT = datetime(2027, 1, 4, 23, 0)
LANCEMENT = datetime(2027, 1, 31, 23, 0)
SECONDE = timedelta(seconds=1)
CALENDRIER = {
    "BETA_PRIVATE_OPENS_AT": datetime(2026, 11, 30, 23, 0),
    "BETA_PRIVATE_SIGNUPS_CLOSE_AT": datetime(2026, 12, 31, 23, 0),
    "BETA_PRIVATE_ENDS_AT": datetime(2027, 1, 15, 23, 0),
    "PUBLIC_BETA_AT": MINUIT,
    "LAUNCH_AT": LANCEMENT,
}


@pytest.fixture
def horloge(monkeypatch):
    for nom, valeur in {**CALENDRIER, "BETA_PRIVATE_INVITE_TOKEN": "jeton-prive", "LAUNCH_NOTIFY_ENABLED": True}.items():
        monkeypatch.setattr(config, nom, valeur)
    heure = {"valeur": MINUIT}

    def regler(moment):
        heure["valeur"] = moment
        return moment

    for module in ("app.services.beta_service", "app.services.launch_service", "app.routes.key"):
        monkeypatch.setattr(f"{module}.now_utc", lambda: heure["valeur"])
    return regler


def inscription(client):
    cle = nouvelle_cle()
    return cle, client.post("/key/register", json={"key_id": cle, "accept_terms": True})


def alertes(emails):
    return [e for e in emails if e["subject"] == "Ouverture de Veilix bloquée : les paiements sont fermés"]


def test_les_dates_par_defaut_sont_celles_annoncees_a_paris():
    code = "from app.core import config\n" + "\n".join(f"print(config.{nom}.isoformat())" for nom in CALENDRIER)
    environnement = {nom: valeur for nom, valeur in os.environ.items() if nom not in CALENDRIER}
    sortie = subprocess.run([sys.executable, "-c", code], cwd=RACINE, env=environnement, capture_output=True, text=True, check=True).stdout
    assert sortie.split() == [valeur.isoformat() for valeur in CALENDRIER.values()]


def test_tout_bascule_a_minuit_heure_de_paris(client, horloge, stripe):
    horloge(MINUIT - SECONDE)
    avant = client.get("/beta/status").json()
    assert (avant["stage"], avant["signup_open"], avant["public"]["open"]) == ("closed", False, False)
    assert inscription(client)[1].status_code == 403

    horloge(MINUIT)
    apres = client.get("/beta/status").json()
    assert (apres["stage"], apres["signup_open"], apres["public"]["open"]) == ("public_beta", True, True)
    cle, reponse = inscription(client)
    assert reponse.status_code == 200
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200


def test_l_inscription_reste_ouverte_a_la_fin_de_la_beta_privee_et_au_lancement(client, horloge, stripe):
    for moment, etape in ((CALENDRIER["BETA_PRIVATE_ENDS_AT"] - SECONDE, "public_beta"), (CALENDRIER["BETA_PRIVATE_ENDS_AT"], "public_beta"), (LANCEMENT - SECONDE, "public_beta"), (LANCEMENT, "launched"), (LANCEMENT + timedelta(days=60), "launched")):
        horloge(moment)
        statut = client.get("/beta/status").json()
        assert (statut["stage"], statut["signup_open"]) == (etape, True)
        assert inscription(client)[1].status_code == 200


def test_la_liste_d_attente_est_prevenue_a_l_ouverture_et_pas_avant(client, db, horloge, stripe, emails):
    horloge(MINUIT - timedelta(days=1))
    inscrire_et_confirmer(client, emails, "attente@example.com")
    assert beta_service.tick(db, horloge(MINUIT - SECONDE))["launch_notified"] == 0
    assert beta_service.tick(db, horloge(MINUIT))["launch_notified"] == 1
    assert emails[-1]["subject"] == "La bêta publique de Veilix est ouverte"


def test_un_testeur_garde_son_acces_jusqu_au_lancement(client, db, horloge, stripe):
    horloge(MINUIT - timedelta(days=1))
    cle = inscrire(client, contact_email="testeur@example.com")
    for moment in (MINUIT, CALENDRIER["BETA_PRIVATE_ENDS_AT"], LANCEMENT - SECONDE):
        assert beta_service.tick(db, horloge(moment))["payment_requested"] == 0
        assert client.get("/alias", headers=entetes(cle)).status_code == 200


def test_aucun_rappel_ni_suspension_apres_la_fin_de_la_beta_privee(client, db, horloge, stripe, emails):
    horloge(MINUIT - timedelta(days=1))
    cle = inscrire(client, contact_email="testeur@example.com")
    fin = CALENDRIER["BETA_PRIVATE_ENDS_AT"]
    assert beta_service.tick(db, horloge(fin - timedelta(hours=1)))["reminders"] == 1
    for moment in (fin, fin + timedelta(days=3)):
        rapport = beta_service.tick(db, horloge(moment))
        assert (rapport["reminders"], rapport["suspended"]) == (0, 0)
    assert client.get("/alias", headers=entetes(cle)).status_code == 200


def test_apres_la_beta_privee_aucun_retour_n_est_reclame(client, db, horloge, stripe, emails):
    horloge(MINUIT - timedelta(days=1))
    inscrire(client, contact_email="testeur@example.com")
    fin = CALENDRIER["BETA_PRIVATE_ENDS_AT"]
    compte = db.query(Key).one()
    compte.feedback_due_at, compte.feedback_notified_at = fin + timedelta(days=3), None
    db.commit()
    emails.clear()
    assert beta_service.tick(db, horloge(fin + timedelta(days=2, hours=12)))["due_notices"] == 0
    assert [e for e in emails if "retour" in e["subject"]] == []


@pytest.mark.parametrize("moment, liste", [(CALENDRIER["BETA_PRIVATE_SIGNUPS_CLOSE_AT"] - timedelta(days=5), True), (CALENDRIER["BETA_PRIVATE_SIGNUPS_CLOSE_AT"] + timedelta(days=2), False), (MINUIT + timedelta(days=1), False)])
def test_un_code_expire_annonce_l_ouverture_a_tous_quand_la_liste_privee_est_fermee(client, db, horloge, stripe, emails, moment, liste):
    adresse = "camille@example.com"
    maintenant = horloge(moment)
    invite = BetaSignup(phase="private", email=seal_service(db, beta_service.BETA_SIGNUP_EMAIL, adresse), email_hmac=hash_email(adresse), status="invited", consent_at=maintenant, created_at=maintenant, queued_at=maintenant)
    db.add(invite)
    db.flush()
    db.add(AccessCode(code_hash="a" * 64, phase="private", status="unused", created_at=maintenant - timedelta(days=7), expires_at=maintenant - timedelta(hours=1), signup_id=invite.id))
    db.commit()
    assert beta_service.expire_unused_codes(db, maintenant) == 1
    [message] = [e for e in emails if "a expiré" in e["subject"]]
    assert ("liste d'attente" in message["text"], "personne suivante" in message["text"]) == (liste, liste)
    assert ("5 janvier 2027" in message["text"], "5 January 2027" in message["text"]) == (not liste, not liste)


def test_le_support_est_prevenu_avant_minuit_si_les_paiements_sont_fermes(db, horloge, emails):
    assert beta_service.tick(db, horloge(MINUIT - timedelta(hours=13)))["opening_watched"] == 0
    assert alertes(emails) == []
    assert beta_service.tick(db, horloge(MINUIT - timedelta(hours=11)))["opening_watched"] == 1
    assert beta_service.tick(db, horloge(MINUIT - timedelta(hours=10)))["opening_watched"] == 0
    [avis] = alertes(emails)
    assert "5 janvier 2027 à 00:00" in avis["text"]
    assert "resteront fermées" in avis["text"]


def test_l_alerte_revient_chaque_jour_tant_que_l_ouverture_est_bloquee(db, horloge, emails):
    for heures in (-11, 2, 3, 26):
        beta_service.tick(db, horloge(MINUIT + timedelta(hours=heures)))
    assert len(alertes(emails)) == 3
    assert "sont fermées" in alertes(emails)[-1]["text"]


def test_aucune_alerte_quand_les_paiements_sont_ouverts(db, horloge, stripe, emails):
    for heures in (-11, 0, 5):
        assert beta_service.tick(db, horloge(MINUIT + timedelta(hours=heures)))["opening_watched"] == 0
    assert alertes(emails) == []


def test_une_alerte_non_partie_est_renvoyee(db, horloge, emails, monkeypatch):
    from app.services import email_service

    envoyer = email_service.send_opening_blocked_to_support

    def panne(*_):
        raise RuntimeError

    monkeypatch.setattr(email_service, "send_opening_blocked_to_support", panne)
    assert launch_service.watch_opening(db, MINUIT) == 0
    monkeypatch.setattr(email_service, "send_opening_blocked_to_support", envoyer)
    assert launch_service.watch_opening(db, MINUIT) == 1
