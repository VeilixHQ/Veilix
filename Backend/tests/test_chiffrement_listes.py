import json

import pytest
from fastapi import HTTPException
from sqlalchemy import text

from app.core import config, envelope, kek
from app.core.encryption import encrypt
from app.models.beta import BetaFeedback, BetaSignup
from app.models.launch import LaunchSignup
from app.models.service_key import ServiceKey
from tests.conftest import migrations_rejouees_depuis
from tests.test_beta_automatique import RETOUR, activer, beta, code_recu, postuler
from tests.test_chiffrement_par_compte import scaleway
from tests.test_liste_lancement import inscrire_et_confirmer, lancement


@pytest.fixture(autouse=True)
def cache_vide():
    envelope.forget()
    yield
    envelope.forget()


def inscriptions_et_retour(client, emails):
    assert postuler(client, "testeur@example.com").status_code == 202
    cle = activer(client, code_recu(emails, "testeur@example.com"))
    assert client.post("/beta/feedback", headers={"X-Veilix-Key-Id": cle}, json=RETOUR).status_code == 200
    inscrire_et_confirmer(client, emails, "lea@example.com")


def valeurs_stockees(db):
    db.expire_all()
    return {
        envelope.BETA_SIGNUP_EMAIL: db.query(BetaSignup.email).scalar(),
        envelope.LAUNCH_SIGNUP_EMAIL: db.query(LaunchSignup.email).scalar(),
        envelope.BETA_FEEDBACK_ANSWERS: db.query(BetaFeedback.answers).scalar(),
    }


def test_listes_et_retours_chiffres_par_la_cle_de_service(client, emails, db, beta, lancement):
    inscriptions_et_retour(client, emails)
    stockees = valeurs_stockees(db)
    for valeur in stockees.values():
        assert valeur.startswith(envelope.SERVICE_PREFIX)
        assert not valeur.startswith("v2:")
        assert "example.com" not in valeur and "libellé" not in valeur
    assert db.query(ServiceKey.dek_wrapped).scalar().startswith(kek.LOCAL_BOUND_PREFIX)
    envelope.forget()
    assert envelope.unseal_service(db, envelope.BETA_SIGNUP_EMAIL, stockees[envelope.BETA_SIGNUP_EMAIL]) == "testeur@example.com"
    assert envelope.unseal_service(db, envelope.LAUNCH_SIGNUP_EMAIL, stockees[envelope.LAUNCH_SIGNUP_EMAIL]) == "lea@example.com"
    assert json.loads(envelope.unseal_service(db, envelope.BETA_FEEDBACK_ANSWERS, stockees[envelope.BETA_FEEDBACK_ANSWERS])) == {**RETOUR, "_compte": db.query(BetaFeedback.key_id).scalar()}


def test_valeur_d_une_liste_illisible_sous_un_autre_usage(client, emails, db, beta, lancement):
    inscriptions_et_retour(client, emails)
    adresse = valeurs_stockees(db)[envelope.LAUNCH_SIGNUP_EMAIL]
    with pytest.raises(HTTPException) as erreur:
        envelope.unseal_service(db, envelope.BETA_SIGNUP_EMAIL, adresse)
    assert erreur.value.status_code == 500
    assert "lea" not in str(erreur.value.detail)


def test_listes_illisibles_sans_le_gestionnaire_de_cles(client, emails, db, beta, lancement, scaleway, monkeypatch):
    monkeypatch.setattr(config, "KEK_PROVIDER", "scaleway")
    inscriptions_et_retour(client, emails)
    assert db.query(ServiceKey.dek_wrapped).scalar().startswith(kek.SCALEWAY_BOUND_PREFIX)
    envelope.forget()
    scaleway.panne = True
    for usage, valeur in valeurs_stockees(db).items():
        with pytest.raises(HTTPException) as erreur:
            envelope.unseal_service(db, usage, valeur)
        assert erreur.value.status_code == 503


def test_migration_convertit_les_listes_chiffrees_avec_la_cle_globale(client, emails, db, beta, lancement):
    inscriptions_et_retour(client, emails)
    with migrations_rejouees_depuis("0029_cle_pgp_chiffree"):
        assert all(valeur.startswith("v2:") for valeur in valeurs_stockees(db).values())
        db.execute(text("UPDATE launch_signups SET email = :valeur"), {"valeur": encrypt("ancien@example.com")[0]})
        db.commit()

    envelope.forget()
    stockees = valeurs_stockees(db)
    assert all(valeur.startswith(envelope.SERVICE_PREFIX) for valeur in stockees.values())
    assert envelope.unseal_service(db, envelope.LAUNCH_SIGNUP_EMAIL, stockees[envelope.LAUNCH_SIGNUP_EMAIL]) == "ancien@example.com"
    assert envelope.unseal_service(db, envelope.BETA_SIGNUP_EMAIL, stockees[envelope.BETA_SIGNUP_EMAIL]) == "testeur@example.com"
    assert json.loads(envelope.unseal_service(db, envelope.BETA_FEEDBACK_ANSWERS, stockees[envelope.BETA_FEEDBACK_ANSWERS])) == {**RETOUR, "_compte": db.query(BetaFeedback.key_id).scalar()}


def test_valeurs_echangees_entre_deux_lignes_refusees(client, emails, db, beta, lancement):
    from app.models.launch import LaunchSignup
    from app.services import beta_service

    inscriptions_et_retour(client, emails)
    autre = envelope.seal_service(db, envelope.LAUNCH_SIGNUP_EMAIL, "pirate@example.com")
    inscrit = db.query(LaunchSignup).one()
    assert beta_service.address_of(db, inscrit, envelope.LAUNCH_SIGNUP_EMAIL) == "lea@example.com"
    inscrit.email = autre
    with pytest.raises(HTTPException) as erreur:
        beta_service.address_of(db, inscrit, envelope.LAUNCH_SIGNUP_EMAIL)
    assert erreur.value.status_code == 500 and "pirate" not in erreur.value.detail

    retour = db.query(BetaFeedback).one()
    assert beta_service.answers_of(db, retour) == RETOUR
    retour.answers = envelope.seal_service(db, envelope.BETA_FEEDBACK_ANSWERS, json.dumps({**RETOUR, "_compte": retour.key_id + 1}))
    with pytest.raises(HTTPException):
        beta_service.answers_of(db, retour)
    retour.answers = envelope.seal_service(db, envelope.BETA_FEEDBACK_ANSWERS, json.dumps(RETOUR))
    assert beta_service.answers_of(db, retour) == RETOUR
