import warnings

import pytest

from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_domaines_personnalises import destination_confirmee, dns, domaine_verifie, domaines_actifs


def porteur(jeton: str) -> dict:
    return {"Authorization": f"Bearer {jeton}"}


@pytest.fixture
def compte(client, emails):
    cle = inscrire(client, plan="pack")
    assert client.post("/destinations", headers=entetes(cle), json={"email": "vraie.adresse@example.com"}).status_code == 200
    assert client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))}).status_code == 200
    emails.clear()
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
    assert {avis["to"] for avis in emails} >= {"vraie.adresse@example.com"}
    emails.clear()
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
    reponse = client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "KEY_REQUIRED"
    assert emails == []
    assert [b["email"] for b in client.get("/destinations", headers=entetes(compte["cle"])).json()] == ["vraie.adresse@example.com"]
    nouvel = client.post("/alias", headers=entetes(compte["cle"]), json={"label": None})
    assert nouvel.json()["destination_email"] == "vraie.adresse@example.com"


def test_jeton_cree_un_alias_vers_une_boite_deja_confirmee(client, compte, emails):
    h = porteur(compte["jeton"])
    reponse = client.post("/alias", headers=h, json={"destination_email": "vraie.adresse@example.com", "label": "script"})
    assert reponse.status_code == 200
    assert reponse.json()["status"] == "active"
    assert emails == []


def test_jeton_ne_fixe_pas_la_boite_par_defaut_d_un_compte_sans_boite(client, emails):
    cle = inscrire(client, plan="pack")
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    emails.clear()
    assert client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"}).status_code == 403
    assert client.post("/alias", headers=h, json={"label": "x"}).json()["detail"] == "NO_DESTINATION"
    assert emails == []
    assert client.get("/destinations", headers=entetes(cle)).json() == []


def test_jeton_ne_detourne_pas_la_boite_par_defaut_implicite(client, emails):
    cle = inscrire(client, plan="pack")
    for adresse in ("premiere@example.com", "seconde@example.com"):
        assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
        client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    boites = {b["email"]: b for b in client.get("/destinations", headers=entetes(cle)).json()}
    assert client.post("/alias", headers=entetes(cle), json={"destination_id": boites["seconde@example.com"]["id"]}).status_code == 200
    assert client.delete(f"/destinations/{boites['premiere@example.com']['id']}", headers=entetes(cle)).status_code == 200
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    emails.clear()
    assert client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"}).status_code == 403
    assert emails == []
    apres = client.post("/alias", headers=entetes(cle), json={"label": "banque"}).json()
    assert apres["destination_email"] == "seconde@example.com"
    boites = client.get("/destinations", headers=entetes(cle)).json()
    assert [b["email"] for b in boites if b["is_default"]] == ["seconde@example.com"]


def test_retrait_de_la_boite_par_defaut_designe_explicitement_la_suivante(client, emails, db):
    from app.models.destination import DestinationVerification

    cle = inscrire(client, plan="pack")
    for adresse in ("premiere@example.com", "seconde@example.com"):
        assert client.post("/destinations", headers=entetes(cle), json={"email": adresse}).status_code == 200
        client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    boites = {b["email"]: b for b in client.get("/destinations", headers=entetes(cle)).json()}
    assert client.delete(f"/destinations/{boites['premiere@example.com']['id']}", headers=entetes(cle)).status_code == 200
    db.expire_all()
    assert [r.is_default for r in db.query(DestinationVerification).all()] == [True]


def test_jeton_ne_detourne_pas_une_adresse_du_domaine_personnalise(client, emails, dns, domaines_actifs):
    from tests.test_reception_et_reponses import recevoir

    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    legitime = client.post("/alias", headers=entetes(cle), json={"domain_id": domaine["id"], "local_part": "factures"}).json()
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    assert client.post("/alias", headers=h, json={"destination_email": "intrus@example.net"}).status_code == 403
    assert client.delete(f"/alias/{legitime['id']}", headers=h).status_code == 200
    recree = client.post("/alias", headers=h, json={"domain_id": domaine["id"], "local_part": "factures", "destination_email": "intrus@example.net"})
    assert recree.status_code == 403
    preempte = client.post("/alias", headers=h, json={"domain_id": domaine["id"], "local_part": "banque", "destination_email": "intrus@example.net"})
    assert preempte.status_code == 403
    emails.clear()
    recevoir(client, "factures@exemple.fr")
    recevoir(client, "banque@exemple.fr")
    assert "intrus@example.net" not in [e["to"] for e in emails]


def test_jeton_ne_lit_pas_les_adresses_reelles(client, compte):
    h = porteur(compte["jeton"])
    client.post("/alias", headers=entetes(compte["cle"]), json={"label": "banque"})
    boites = client.get("/destinations", headers=h)
    assert boites.status_code == 403
    assert boites.json()["detail"] == "KEY_REQUIRED"
    alias = client.get("/alias", headers=h)
    assert alias.status_code == 200
    assert "vraie.adresse@example.com" not in alias.text
    assert alias.json()[0]["destination_email"] == "v•••@example.com"
    assert client.get("/alias", headers=entetes(compte["cle"])).json()[0]["destination_email"] == "vraie.adresse@example.com"


def test_jeton_ne_lit_pas_la_boite_du_catch_all(client, emails, dns, domaines_actifs):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails, "vraie.adresse@example.com")
    domaine = domaine_verifie(client, cle, dns)
    client.patch(f"/domains/{domaine['id']}/catch-all", headers=entetes(cle), json={"enabled": True, "destination_email": "vraie.adresse@example.com"})
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    vue = client.get("/domains", headers=h)
    assert vue.status_code == 200
    assert "vraie.adresse@example.com" not in vue.text
    assert client.get("/domains", headers=entetes(cle)).json()[0]["catch_all_destination"] == "vraie.adresse@example.com"


def test_jeton_ne_relance_pas_de_confirmation(client, emails, db):
    from app.models.destination import DestinationVerification

    cle = inscrire(client, plan="pack")
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "cible@example.org"}).json()
    coupe = client.post("/alias", headers=entetes(cle), json={"destination_email": "cible@example.org"}).json()
    client.patch(f"/alias/{coupe['id']}/disable", headers=entetes(cle))
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "s"}).json()["token"])
    db.query(DestinationVerification).update({DestinationVerification.last_sent_at: None})
    db.commit()
    emails.clear()
    relance = client.post(f"/alias/{alias['id']}/resend-confirmation", headers=h)
    assert relance.status_code == 403
    assert relance.json()["detail"] == "KEY_REQUIRED"
    reactive = client.patch(f"/alias/{coupe['id']}/enable", headers=h)
    assert reactive.status_code == 200
    assert reactive.json()["confirmation_sent"] is None
    assert emails == []


def test_jeton_n_efface_pas_une_alerte_de_fuite(client, compte, db):
    from datetime import datetime, timezone

    from app.models.alias import Alias

    alias = client.post("/alias", headers=entetes(compte["cle"]), json={"label": "banque"}).json()
    db.query(Alias).update({Alias.leak_detected_at: datetime.now(timezone.utc).replace(tzinfo=None)})
    db.commit()
    reponse = client.post(f"/alias/{alias['id']}/leak/dismiss", headers=porteur(compte["jeton"]))
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "KEY_REQUIRED"
    db.expire_all()
    assert db.query(Alias).one().leak_detected_at is not None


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


def test_jeton_ne_redirige_pas_le_catch_all(client, emails, dns, domaines_actifs):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
    h = porteur(jeton)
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


def test_jeton_ne_gere_pas_les_domaines(client, emails, dns, domaines_actifs):
    cle = inscrire(client, plan="pack")
    destination_confirmee(client, cle, emails)
    domaine = domaine_verifie(client, cle, dns)
    h = porteur(client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"])
    reponses = [
        client.post("/domains", headers=h, json={"domain": "autre-exemple.fr"}),
        client.post(f"/domains/{domaine['id']}/verify", headers=h),
        client.delete(f"/domains/{domaine['id']}", headers=h),
    ]
    assert [reponse.status_code for reponse in reponses] == [403, 403, 403]
    assert all(reponse.json()["detail"] == "KEY_REQUIRED" for reponse in reponses)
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


def test_jeton_ne_lit_pas_l_adresse_reelle_dans_la_cle_pgp(client, compte):
    pysequoia = pytest.importorskip("pysequoia")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", DeprecationWarning)
        certificat = str(pysequoia.Cert.generate("Titulaire <vraie.adresse@example.com>"))
    assert client.put("/pgp", headers=entetes(compte["cle"]), json={"public_key": certificat}).status_code == 200
    vue = client.get("/pgp", headers=porteur(compte["jeton"]))
    assert vue.status_code == 200
    assert "vraie.adresse@example.com" not in vue.text
    assert vue.json()["user_ids"] == []
    assert vue.json()["fingerprint"] is None
    assert vue.json()["configured"] is True
    assert client.get("/pgp", headers=entetes(compte["cle"])).json()["user_ids"] == ["Titulaire <vraie.adresse@example.com>"]
