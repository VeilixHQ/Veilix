import secrets

import pytest

from app.core.keys import stored_key_id
from app.models.api_token import ApiToken
from app.models.key import Key
from app.models.recovery import RecoveryMethod
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation, nouvelle_cle


def moyen(kind="file"):
    return {"kind": kind, "lookup_id": secrets.token_urlsafe(24), "sealed_secret": "vrk1:" + secrets.token_urlsafe(80), "label": "Test"}


def _statut(db, cle, statut, raison=None):
    db.query(Key).filter(Key.key_id == stored_key_id(cle)).update({Key.status: statut, Key.suspension_reason: raison})
    db.commit()


def test_l_intrus_qui_a_utilise_un_fichier_vole_est_ecarte_par_le_renouvellement(client, db):
    cle = inscrire(client, plan="pack")
    corps = moyen()
    client.post("/recovery", headers=entetes(cle), json=corps)
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 200
    client.post("/api-tokens", headers=entetes(cle), json={"name": "Script de l'intrus"})

    nouvelle = nouvelle_cle()
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle})
    assert reponse.status_code == 200, reponse.text
    assert reponse.json() == {"recovery_methods_removed": 1, "api_tokens_revoked": 1}

    assert client.get("/key/me", headers=entetes(cle)).status_code == 401
    assert client.get("/key/me", headers=entetes(nouvelle)).status_code == 200
    assert client.post("/key/verify", json={"key_id": cle}).json()["exists"] is False
    assert client.post("/key/verify", json={"key_id": nouvelle}).json()["exists"] is True
    assert client.post("/recovery/unlock", json={"lookup_id": corps["lookup_id"]}).status_code == 404
    db.expire_all()
    assert db.query(RecoveryMethod).count() == 0
    assert db.query(ApiToken).count() == 0
    assert db.query(Key).count() == 1


def test_les_donnees_chiffrees_du_compte_restent_lisibles_apres_renouvellement(client, emails, db):
    cle = inscrire(client, plan="pack")
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    avant = client.get("/alias", headers=entetes(cle)).json()

    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle}).status_code == 200

    apres = client.get("/alias", headers=entetes(nouvelle))
    assert apres.status_code == 200
    assert apres.json() == avant
    assert any(a["id"] == alias["id"] and a["destination_email"] == "alice@example.com" for a in apres.json())
    boites = client.get("/destinations", headers=entetes(nouvelle))
    assert boites.status_code == 200
    assert "alice@example.com" in boites.text


def test_le_jeton_d_api_ne_peut_pas_renouveler_la_cle(client, db):
    cle = inscrire(client, plan="pack")
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()["token"]
    reponse = client.post("/key/rotate", headers={"Authorization": f"Bearer {jeton}"}, json={"key_id": nouvelle_cle()})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "KEY_REQUIRED"
    assert client.get("/key/me", headers=entetes(cle)).status_code == 200


def test_une_cle_deja_prise_est_refusee_sans_rien_effacer(client, db):
    cle = inscrire(client)
    autre = inscrire(client)
    client.post("/recovery", headers=entetes(cle), json=moyen())
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": autre})
    assert reponse.status_code == 409
    assert reponse.json()["detail"] == "KEY_TAKEN"
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": cle})
    assert reponse.status_code == 409
    assert client.get("/key/me", headers=entetes(cle)).status_code == 200
    assert client.get("/key/me", headers=entetes(autre)).status_code == 200
    db.expire_all()
    assert db.query(RecoveryMethod).count() == 1


@pytest.mark.parametrize("valeur", ["", "abc", "G" * 64, "h:" + "a" * 64, "A" * 64])
def test_format_de_la_nouvelle_cle_controle(client, valeur):
    cle = inscrire(client)
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": valeur}).status_code == 422
    assert client.get("/key/me", headers=entetes(cle)).status_code == 200


@pytest.mark.parametrize("statut, raison", [("pending_payment", None), ("suspended", "feedback"), ("suspended", "abuse")])
def test_un_compte_suspendu_ou_en_attente_de_paiement_peut_renouveler_sa_cle(client, db, statut, raison):
    cle = inscrire(client)
    client.post("/recovery", headers=entetes(cle), json=moyen())
    _statut(db, cle, statut, raison)
    nouvelle = nouvelle_cle()
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle})
    assert reponse.status_code == 200, reponse.text
    db.expire_all()
    compte = db.query(Key).one()
    assert compte.key_id == stored_key_id(nouvelle)
    assert compte.status == statut
    assert db.query(RecoveryMethod).count() == 0


def test_cle_inconnue_refusee(client):
    assert client.post("/key/rotate", headers=entetes(nouvelle_cle()), json={"key_id": nouvelle_cle()}).status_code == 401


def test_une_cle_d_administration_configuree_ne_se_renouvelle_pas_ici(client, db, monkeypatch):
    from app import plans

    cle = nouvelle_cle()
    monkeypatch.setattr(plans, "ADMIN_KEYS", {stored_key_id(cle)})
    assert client.post("/key/verify", json={"key_id": cle}).json()["exists"] is True
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()})
    assert reponse.status_code == 409
    assert reponse.json()["detail"] == "ADMIN_KEY_ROTATION"
    assert client.get("/key/me", headers=entetes(cle)).status_code == 200
