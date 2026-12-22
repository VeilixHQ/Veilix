import secrets
import threading

import pytest
from fastapi import HTTPException

from app.core.keys import stored_key_id
from app.models.api_token import ApiToken
from app.models.key import Key
from app.models.recovery import RecoveryMethod
from app.db.session import SessionLocal
from app.schemas.recovery import RecoveryCreate
from app.services import api_token_service, key_service, recovery_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation, nouvelle_cle
from tests.test_domaines_personnalises import dns, domaines_actifs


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
    assert reponse.json() == {"recovery_methods_removed": 1, "api_tokens_revoked": 1, "catch_alls_disabled": 0}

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


def _avis(emails):
    return [e for e in emails if e["subject"].startswith("Votre clé Veilix a été renouvelée")]


def test_le_renouvellement_annule_les_liens_de_confirmation_en_attente(client, emails, db):
    cle = inscrire(client, plan="pack")
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "attaquant@evil.example"}).json()
    lien = jeton_de(lien_de_confirmation(emails[-1]))
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    assert client.post("/destination/confirm", json={"token": lien}).status_code == 400
    from app.models.alias import Alias

    db.expire_all()
    assert db.get(Alias, alias["id"]).status == "pending"


def test_le_renouvellement_coupe_le_catch_all(client, emails, db, dns, domaines_actifs):
    from tests.test_domaines_personnalises import destination_confirmee, domaine_verifie
    from tests.test_reception_et_reponses import recevoir

    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails, "attaquant@evil.example")
    domaine = domaine_verifie(client, cle, dns)
    assert client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "attaquant@evil.example"}).status_code == 200
    nouvelle = nouvelle_cle()
    reponse = client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle})
    assert reponse.json()["catch_alls_disabled"] == 1
    assert client.get("/domains", headers=entetes(nouvelle)).json()[0]["catch_all"] is False
    emails.clear()
    recevoir(client, "facture@exemple.fr")
    assert "attaquant@evil.example" not in [e["to"] for e in emails]


def test_le_renouvellement_previent_le_contact_et_les_boites_confirmees(client, emails):
    cle = inscrire(client, plan="pack", contact_email="contact@example.com")
    client.post("/alias", headers=entetes(cle), json={"destination_email": "boite@example.com"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    client.post("/alias", headers=entetes(cle), json={"destination_email": "en.attente@example.com"})
    emails.clear()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    avis = _avis(emails)
    assert sorted(e["to"] for e in avis) == ["boite@example.com", "contact@example.com"]
    for message in avis:
        assert "renouvelée" in message["text"] and "renewed" in message["text"]
        assert "http" not in message["text"]
        assert "boite@example.com" not in message["text"] and "contact@example.com" not in message["text"]


def test_le_renouvellement_sans_adresse_connue_n_envoie_rien(client, emails, db):
    cle = inscrire(client, plan="pack")
    db.query(Key).filter(Key.key_id == stored_key_id(cle)).update({Key.contact_email: None, Key.contact_email_hmac: None})
    db.commit()
    emails.clear()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    assert emails == []


def test_l_echec_de_l_avis_ne_bloque_pas_le_renouvellement(client, monkeypatch):
    from app.services import email_service

    def panne(*args, **kwargs):
        raise email_service.SendError("HTTP 500")

    monkeypatch.setattr(email_service, "send_message", panne)
    cle = inscrire(client, plan="pack", contact_email="contact@example.com")
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle}).status_code == 200
    assert client.get("/key/me", headers=entetes(nouvelle)).status_code == 200


def test_le_renouvellement_est_limite_par_compte(client, monkeypatch):
    from app.core import limiter

    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    cle = inscrire(client, plan="pack")
    codes = []
    for numero in range(4):
        suivante = nouvelle_cle()
        reponse = client.post("/key/rotate", headers={**entetes(cle), "X-Real-IP": f"203.0.113.{numero + 1}"}, json={"key_id": suivante})
        codes.append(reponse.status_code)
        if reponse.status_code == 200:
            cle = suivante
    assert codes == [200, 200, 200, 429]


def _pendant_le_renouvellement(monkeypatch, action):
    original = key_service._evict_previous_holder
    concurrente: dict = {}

    def dans_un_fil():
        session = SessionLocal()
        try:
            concurrente["resultat"] = action(session)
        except HTTPException as refus:
            concurrente["resultat"] = refus.status_code
        finally:
            session.close()

    def evincer_puis_laisser_passer(db, key_id):
        resultat = original(db, key_id)
        if "fil" not in concurrente:
            concurrente["fil"] = threading.Thread(target=dans_un_fil)
            concurrente["fil"].start()
            concurrente["fil"].join(timeout=1)
        return resultat

    monkeypatch.setattr(key_service, "_evict_previous_holder", evincer_puis_laisser_passer)
    return concurrente


def _compte(session, cle):
    return session.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def test_un_jeton_cree_pendant_le_renouvellement_ne_lui_survit_pas(client, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    concurrente = _pendant_le_renouvellement(monkeypatch, lambda session: api_token_service.create_token(session, _compte(session, cle), "Intrus")[1])
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    concurrente["fil"].join(timeout=10)
    assert concurrente["resultat"] == 401
    db.expire_all()
    assert db.query(ApiToken).count() == 0


def test_un_moyen_de_recuperation_ajoute_pendant_le_renouvellement_ne_lui_survit_pas(client, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    concurrente = _pendant_le_renouvellement(monkeypatch, lambda session: recovery_service.add_method(session, _compte(session, cle), RecoveryCreate(**moyen())).id)
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    concurrente["fil"].join(timeout=10)
    assert concurrente["resultat"] == 401
    db.expire_all()
    assert db.query(RecoveryMethod).count() == 0


def test_un_second_renouvellement_avec_l_ancienne_cle_est_refuse(client, db, monkeypatch):
    cle = inscrire(client, plan="pack")
    intrus = nouvelle_cle()
    concurrente = _pendant_le_renouvellement(monkeypatch, lambda session: key_service.rotate_key(session, _compte(session, cle), intrus))
    titulaire = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": titulaire}).status_code == 200
    concurrente["fil"].join(timeout=10)
    assert concurrente["resultat"] == 409
    assert client.post("/key/verify", json={"key_id": titulaire}).json()["exists"] is True
    assert client.post("/key/verify", json={"key_id": intrus}).json()["exists"] is False


def test_le_renouvellement_retire_la_boite_par_defaut_choisie_par_l_intrus(client, emails):
    from tests.test_reception_et_reponses import recevoir

    cle = inscrire(client, plan="pack")
    for adresse in ("titulaire@example.com", "intrus@evil.example"):
        assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
        assert client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))}).status_code == 200
    boites = {b["email"]: b for b in client.get("/destinations", headers=entetes(cle)).json()}
    for _ in range(2):
        assert client.post("/alias", headers=entetes(cle), json={"destination_id": boites["titulaire@example.com"]["id"]}).status_code == 200
    assert client.post(f"/destinations/{boites['intrus@evil.example']['id']}/default", headers=entetes(cle)).status_code == 200
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle}).status_code == 200
    apres = client.get("/destinations", headers=entetes(nouvelle)).json()
    assert [b["email"] for b in apres if b["is_default"]] == ["titulaire@example.com"]
    alias = client.post("/alias", headers=entetes(nouvelle), json={"label": "banque"}).json()
    assert alias["destination_email"] == "titulaire@example.com"
    emails.clear()
    recevoir(client, alias["alias_email"])
    assert "intrus@evil.example" not in [e["to"] for e in emails]


def test_apres_renouvellement_la_boite_la_plus_ancienne_l_emporte_sur_celle_qui_a_le_plus_d_alias(client, emails):
    cle = inscrire(client, plan="pack")
    for adresse in ("titulaire@example.com", "intrus@evil.example"):
        assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
        assert client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))}).status_code == 200
    boites = {b["email"]: b for b in client.get("/destinations", headers=entetes(cle)).json()}
    for adresse, nombre in (("titulaire@example.com", 2), ("intrus@evil.example", 3)):
        for _ in range(nombre):
            assert client.post("/alias", headers=entetes(cle), json={"destination_id": boites[adresse]["id"]}).status_code == 200
    assert client.post(f"/destinations/{boites['intrus@evil.example']['id']}/default", headers=entetes(cle)).status_code == 200
    nouvelle = nouvelle_cle()
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle}).status_code == 200
    apres = client.get("/destinations", headers=entetes(nouvelle)).json()
    assert [b["email"] for b in apres if b["is_default"]] == ["titulaire@example.com"]
    assert client.post("/alias", headers=entetes(nouvelle), json={"label": "banque"}).json()["destination_email"] == "titulaire@example.com"
