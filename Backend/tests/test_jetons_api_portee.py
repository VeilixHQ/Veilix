import warnings

import pytest

from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_domaines_personnalises import destination_confirmee, dns, domaine_verifie, mailgun_domaines


def porteur(jeton: str) -> dict:
    return {"Authorization": f"Bearer {jeton}"}


@pytest.fixture
def compte(client, emails):
    cle = inscrire(client, plan="pack")
    assert client.post("/destinations", headers=entetes(cle), json={"email": "vraie.adresse@example.com"}).status_code == 200
    assert client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))}).status_code == 200
    emails.clear()
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
    return {"cle": cle, "jeton": jeton}


def test_jeton_n_ajoute_ni_ne_modifie_les_boites_de_destination(client, compte, emails):
    h = porteur(compte["jeton"])
    [boite] = client.get("/destinations", headers=entetes(compte["cle"])).json()
    reponses = [
        client.post("/destinations", headers=h, json={"email": "intrus@example.net"}),
        client.post(f"/destinations/{boite['id']}/default", headers=h),
        client.post(f"/destinations/{boite['id']}/resend", headers=h),
        client.delete(f"/destinations/{boite['id']}", headers=h),
    ]
    assert [reponse.status_code for reponse in reponses] == [403, 403, 403, 403]
    assert emails == []
    assert [b["email"] for b in client.get("/destinations", headers=entetes(compte["cle"])).json()] == ["vraie.adresse@example.com"]


def test_jeton_ne_detourne_pas_les_futurs_alias(client, compte, emails):
    h = porteur(compte["jeton"])
    client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    boite = next(b for b in client.get("/destinations", headers=entetes(compte["cle"])).json() if b["email"] == "intrus@example.net")
    assert client.post(f"/destinations/{boite['id']}/default", headers=h).status_code == 403
    nouvel = client.post("/alias", headers=entetes(compte["cle"]), json={"label": None})
    assert nouvel.json()["destination_email"] == "vraie.adresse@example.com"


def test_jeton_ne_touche_pas_au_chiffrement_pgp(client, compte):
    pysequoia = pytest.importorskip("pysequoia")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        victime = str(pysequoia.Cert.generate("Victime <vraie.adresse@example.com>"))
        intrus = str(pysequoia.Cert.generate("Intrus <intrus@example.net>"))
    empreinte = client.put("/pgp", headers=entetes(compte["cle"]), json={"public_key": victime}).json()["fingerprint"]
    h = porteur(compte["jeton"])
    reponses = [
        client.patch("/pgp", headers=h, json={"enabled": False}),
        client.put("/pgp", headers=h, json={"public_key": intrus}),
        client.delete("/pgp", headers=h),
    ]
    assert [reponse.status_code for reponse in reponses] == [403, 403, 403]
    etat = client.get("/pgp", headers=entetes(compte["cle"])).json()
    assert etat["fingerprint"] == empreinte and etat["enabled"] is True


def test_jeton_ne_redirige_pas_le_catch_all(client, emails, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
    h = porteur(jeton)
    client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    reponse = client.patch(f"/domains/{domaine['id']}/catch-all", headers=h, json={"enabled": True, "destination_email": "intrus@example.net"})
    assert reponse.status_code == 403
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all"] is False


def test_jeton_garde_la_gestion_des_alias(client, compte):
    h = porteur(compte["jeton"])
    cree = client.post("/alias", headers=h, json={"label": "script"})
    assert cree.status_code == 200
    assert client.get("/alias", headers=h).status_code == 200
    assert client.patch(f"/alias/{cree.json()['id']}/disable", headers=h).status_code == 200
    assert client.get("/pgp", headers=h).status_code == 200
    assert client.get("/domains", headers=h).status_code == 200


def test_jeton_ne_gere_pas_les_domaines(client, emails, dns, mailgun_domaines):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    appels_avant = list(mailgun_domaines)
    reponses = [
        client.post("/domains", headers=h, json={"domain": "autre-exemple.fr"}),
        client.post(f"/domains/{domaine['id']}/verify", headers=h),
        client.delete(f"/domains/{domaine['id']}", headers=h),
    ]
    assert [reponse.status_code for reponse in reponses] == [403, 403, 403]
    assert all(reponse.json()["detail"] == "KEY_REQUIRED" for reponse in reponses)
    assert mailgun_domaines == appels_avant
    assert [d["domain"] for d in client.get("/domains", headers=entetes(cle)).json()] == ["exemple.fr"]


def test_jeton_ne_coupe_pas_les_alertes_de_fuite(client, compte):
    h = porteur(compte["jeton"])
    reponse = client.patch("/preferences", headers=h, json={"leak_alerts": False, "weekly_digest": False})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "KEY_REQUIRED"
    assert client.get("/preferences", headers=h).status_code == 200
    assert client.get("/preferences", headers=entetes(compte["cle"])).json()["leak_alerts"] is True


def test_la_cle_garde_la_gestion_des_domaines_et_des_preferences(client, compte):
    assert client.patch("/preferences", headers=entetes(compte["cle"]), json={"leak_alerts": False}).status_code == 200
    assert client.get("/preferences", headers=entetes(compte["cle"])).json()["leak_alerts"] is False
