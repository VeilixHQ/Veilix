from app.core.encryption import hash_email
from app.core.envelope import ALIAS_DESTINATION, seal
from app.models.alias import Alias
from app.models.destination import DestinationVerification
from app.models.key import Key
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation


def remplir(db, nombre, statut="active"):
    proprietaire = db.query(Key).one()
    chiffre, version = seal(db, proprietaire.id, "alice@example.com", ALIAS_DESTINATION)
    db.add_all([
        Alias(key_id=proprietaire.id, alias_email=f"q{statut}{i}@alias.veilix-tests.fr", destination_email=chiffre,
              key_version=version, email_hmac=hash_email("alice@example.com"), status=statut)
        for i in range(nombre)
    ])
    db.commit()


def boites(client, cle):
    reponse = client.get("/destinations", headers=entetes(cle))
    assert reponse.status_code == 200, reponse.text
    return reponse.json()


def test_les_alias_desactives_ne_comptent_pas_dans_le_quota(client, db):
    cle = inscrire(client)
    remplir(db, 100, "disabled")
    assert client.get("/key/me", headers=entetes(cle)).json()["aliases_used"] == 0
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    assert reponse.status_code == 200, reponse.text


def test_reactivation_refusee_au_dela_du_quota(client, db):
    cle = inscrire(client)
    remplir(db, 100)
    remplir(db, 1, "disabled")
    alias_id = db.query(Alias).filter(Alias.status == "disabled").one().id
    reponse = client.patch(f"/alias/{alias_id}/enable", headers=entetes(cle))
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "LIMIT_REACHED_PRO"
    assert db.query(Alias).filter(Alias.id == alias_id).one().status == "disabled"


def test_reactivation_possible_sous_le_quota(client, db):
    cle = inscrire(client)
    remplir(db, 1, "disabled")
    alias_id = db.query(Alias).one().id
    assert client.patch(f"/alias/{alias_id}/enable", headers=entetes(cle)).status_code == 200


def test_ajout_d_une_boite_envoie_une_confirmation_et_devient_par_defaut(client, emails, db):
    cle = inscrire(client)
    liste = client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"}).json()
    assert len(liste) == 1
    assert liste[0]["email"] == "alice@example.com"
    assert liste[0]["verified"] is False
    assert liste[0]["is_default"] is True
    assert len(emails) == 1
    enregistrement = db.query(DestinationVerification).one()
    assert enregistrement.email_encrypted.startswith("v4:")
    assert "alice" not in enregistrement.email_encrypted

    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    assert boites(client, cle)[0]["verified"] is True


def test_creation_en_un_clic_vers_la_boite_par_defaut(client, emails):
    cle = inscrire(client)
    assert client.post("/alias", headers=entetes(cle), json={}).json()["detail"] == "NO_DESTINATION"
    client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    reponse = client.post("/alias", headers=entetes(cle), json={"label": "amazon.fr"})
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["destination_email"] == "alice@example.com"
    assert reponse.json()["status"] == "active"


def test_choix_de_la_boite_par_identifiant_et_changement_par_defaut(client, emails):
    cle = inscrire(client)
    client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"})
    liste = client.post("/destinations", headers=entetes(cle), json={"email": "bob@example.com"}).json()
    bob = next(item for item in liste if item["email"] == "bob@example.com")
    assert bob["is_default"] is False
    reponse = client.post("/alias", headers=entetes(cle), json={"destination_id": bob["id"]})
    assert reponse.json()["destination_email"] == "bob@example.com"
    liste = client.post(f"/destinations/{bob['id']}/default", headers=entetes(cle)).json()
    assert next(item for item in liste if item["is_default"])["email"] == "bob@example.com"
    assert client.post("/alias", headers=entetes(cle), json={}).json()["destination_email"] == "bob@example.com"


def test_une_boite_utilisee_ne_peut_pas_etre_retiree(client):
    cle = inscrire(client)
    client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"})
    boite = boites(client, cle)[0]
    assert boite["aliases"] == 1
    reponse = client.delete(f"/destinations/{boite['id']}", headers=entetes(cle))
    assert reponse.status_code == 409
    assert reponse.json()["detail"] == "DESTINATION_IN_USE"


def test_retrait_d_une_boite_inutilisee(client):
    cle = inscrire(client)
    liste = client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"}).json()
    assert client.delete(f"/destinations/{liste[0]['id']}", headers=entetes(cle)).json() == []


def test_limite_de_boites_appliquee_a_l_ajout(client):
    cle = inscrire(client)
    for adresse in ("a@example.com", "b@example.com", "c@example.com"):
        assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
    reponse = client.post("/destinations", headers=entetes(cle), json={"email": "d@example.com"})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "DESTINATION_LIMIT"


def test_boites_d_un_autre_compte_invisibles(client):
    premiere = inscrire(client)
    seconde = inscrire(client)
    client.post("/destinations", headers=entetes(premiere), json={"email": "alice@example.com"})
    assert boites(client, seconde) == []


def test_adresse_veilix_refusee_comme_boite(client):
    cle = inscrire(client)
    reponse = client.post("/destinations", headers=entetes(cle), json={"email": "x@alias.veilix-tests.fr"})
    assert reponse.status_code == 400


def test_modifier_la_note_d_un_alias(client):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    reponse = client.patch(f"/alias/{alias['id']}", headers=entetes(cle), json={"label": "  amazon.fr "})
    assert reponse.json()["label"] == "amazon.fr"
    assert client.patch(f"/alias/{alias['id']}", headers=entetes(cle), json={"label": ""}).json()["label"] is None
    autre = inscrire(client)
    assert client.patch(f"/alias/{alias['id']}", headers=entetes(autre), json={"label": "x"}).status_code == 404


def test_boite_d_un_autre_compte_inutilisable(client, emails, db):
    premiere = inscrire(client)
    seconde = inscrire(client)
    boite = client.post("/destinations", headers=entetes(premiere), json={"email": "alice@example.com"}).json()[0]["id"]
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    emails.clear()

    alias = client.post("/alias", headers=entetes(seconde), json={"destination_id": boite})
    assert alias.status_code == 404 and "alice" not in alias.text
    for reponse in (
        client.post(f"/destinations/{boite}/default", headers=entetes(seconde)),
        client.post(f"/destinations/{boite}/resend", headers=entetes(seconde)),
        client.delete(f"/destinations/{boite}", headers=entetes(seconde)),
    ):
        assert reponse.status_code == 404 and "alice" not in reponse.text
    assert emails == []
    assert boites(client, seconde) == []
    assert db.query(Alias).count() == 0
    assert [(b["id"], b["verified"], b["is_default"]) for b in boites(client, premiere)] == [(boite, True, True)]
