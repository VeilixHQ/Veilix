from app.models.key import Key
from tests.conftest import entetes, inscrire


def creer(client, cle, destination):
    return client.post("/alias", headers=entetes(cle), json={"destination_email": destination})


def compte(client, cle):
    return client.get("/key/me", headers=entetes(cle)).json()


def definir_plan(db, plan):
    db.query(Key).update({Key.plan: plan})
    db.commit()


def test_pro_limite_a_trois_boites_de_destination(client):
    cle = inscrire(client)
    for i in range(3):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    refus = creer(client, cle, "quatrieme@example.com")
    assert refus.status_code == 403
    assert refus.json()["detail"] == "DESTINATION_LIMIT"
    donnees = compte(client, cle)
    assert donnees["destinations_used"] == 3
    assert donnees["destination_limit"] == 3


def test_une_destination_deja_utilisee_reste_autorisee(client):
    cle = inscrire(client)
    for i in range(3):
        creer(client, cle, f"boite{i}@example.com")
    assert creer(client, cle, "boite1@example.com").status_code == 200
    assert creer(client, cle, "BOITE2@example.com".lower()).status_code == 200
    assert compte(client, cle)["aliases_used"] == 5


def test_refus_de_destination_ne_consomme_pas_de_credit(client, db):
    cle = inscrire(client, plan="credits")
    db.query(Key).update({Key.credits: 10})
    db.commit()
    for i in range(3):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    assert creer(client, cle, "boite9@example.com").status_code == 403
    db.expire_all()
    assert db.query(Key).one().credits == 7


def test_pack_limite_a_dix_boites_de_destination(client, db):
    cle = inscrire(client, plan="pack")
    for i in range(10):
        assert creer(client, cle, f"boite{i}@example.com").status_code == 200
    assert creer(client, cle, "onzieme@example.com").status_code == 403
    assert compte(client, cle)["destination_limit"] == 10


def test_supprimer_un_alias_libere_la_boite(client):
    cle = inscrire(client)
    ids = [creer(client, cle, f"boite{i}@example.com").json()["id"] for i in range(3)]
    client.delete(f"/alias/{ids[0]}", headers=entetes(cle))
    assert creer(client, cle, "nouvelle@example.com").status_code == 200


def ajouter_puis_retirer(client, cle, adresse):
    ajout = client.post("/destinations", headers=entetes(cle), json={"email": adresse})
    if ajout.status_code != 200:
        return ajout
    boite = next(item["id"] for item in ajout.json() if item["email"] == adresse)
    assert client.delete(f"/destinations/{boite}", headers=entetes(cle)).status_code == 200
    return ajout


def confirmations_envoyees_a(emails, adresse):
    return len([e for e in emails if e["to"] == adresse])


def test_retirer_puis_rajouter_une_boite_ne_remet_pas_les_envois_a_zero(client, emails):
    cle = inscrire(client)
    codes = [ajouter_puis_retirer(client, cle, "victime@example.com").status_code for _ in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    assert confirmations_envoyees_a(emails, "victime@example.com") == 3


def test_plafond_par_adresse_tous_comptes_confondus(client, emails):
    comptes = [inscrire(client) for _ in range(3)]
    for cle in comptes:
        for _ in range(2):
            assert ajouter_puis_retirer(client, cle, "victime@example.com").status_code == 200
    assert ajouter_puis_retirer(client, inscrire(client), "victime@example.com").status_code == 429
    assert confirmations_envoyees_a(emails, "victime@example.com") == 6


def test_boites_en_attente_retirees_comptees_dans_le_plafond(client, emails):
    cle = inscrire(client)
    for numero in range(5):
        assert ajouter_puis_retirer(client, cle, f"cible{numero}@example.com").status_code == 200
    refus = client.post("/destinations", headers=entetes(cle), json={"email": "cible5@example.com"})
    assert refus.status_code == 429
    assert refus.json()["detail"] == "Trop d'adresses en attente de confirmation. Réessayez plus tard."
    assert confirmations_envoyees_a(emails, "cible5@example.com") == 0
