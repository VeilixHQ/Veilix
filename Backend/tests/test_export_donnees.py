import json

from tests.conftest import entetes, inscrire


def test_export_complet_sans_la_cle_d_acces(client):
    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com", "label": "amazon.fr"}).json()
    client.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(cle), json={"sender": "promo@marque.fr"})
    reponse = client.get("/account/export", headers=entetes(cle))
    assert reponse.status_code == 200, reponse.text
    donnees = reponse.json()
    assert donnees["account"]["plan"] == "pro"
    assert donnees["mailboxes"][0]["email"] == "alice@example.com"
    assert donnees["aliases"][0]["note"] == "amazon.fr"
    assert donnees["aliases"][0]["blocked_senders"][0]["sender"] == "promo@marque.fr"
    assert cle not in json.dumps(donnees)


def test_export_exige_une_cle(client):
    assert client.get("/account/export").status_code == 422
