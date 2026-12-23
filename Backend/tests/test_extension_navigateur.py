import hashlib
import secrets
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.core.keys import stored_key_id
from app.models.alias import Alias
from app.models.api_token import EXTENSION, ApiToken
from app.models.key import Key
from app.services import reencryption_service, site_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation, migrations_rejouees_depuis, nouvelle_cle


def maintenant() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def porteur(jeton: str) -> dict:
    return {"Authorization": f"Bearer {jeton}"}


def connecter(client, cle: str, nom: str = "Chrome sur Windows"):
    jeton = "vlx_" + secrets.token_urlsafe(32)
    reponse = client.post("/extension/devices", headers=entetes(cle), json={"token_hash": hashlib.sha256(jeton.encode()).hexdigest(), "name": nom})
    return jeton, reponse


def compte_confirme(client, emails, plan="pro") -> str:
    cle = inscrire(client, plan=plan)
    client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"})
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    return cle


def test_connexion_d_un_appareil_puis_creation_d_un_alias(client, emails, db):
    cle = compte_confirme(client, emails)
    emails.clear()
    jeton, reponse = connecter(client, cle)
    assert reponse.status_code == 200 and reponse.json()["name"] == "Chrome sur Windows"
    assert jeton not in str(reponse.json())
    assert any("extension" in email["subject"] for email in emails)
    alias = client.post("/alias", headers=porteur(jeton), json={"site": "www.boutique.co.uk"}).json()
    assert alias["status"] == "active"
    assert alias["sites"] == ["boutique.co.uk"]
    assert alias["created_at"]
    assert alias["destination_email"] == "a•••@example.com"
    assert client.get("/alias", headers=entetes(cle)).json()[0]["sites"] == ["boutique.co.uk"]


@pytest.mark.parametrize("plan, limite", [("pro", 3), ("pack", 10)])
def test_nombre_d_appareils_limite_selon_l_offre(client, plan, limite):
    cle = inscrire(client, plan=plan)
    for rang in range(limite):
        assert connecter(client, cle, f"Appareil {rang}")[1].status_code == 200
    refus = connecter(client, cle)[1]
    assert (refus.status_code, refus.json()["detail"]) == (403, "DEVICE_LIMIT")
    etat = client.get("/extension/devices", headers=entetes(cle)).json()
    assert etat["limit"] == limite and len(etat["devices"]) == limite
    assert client.delete(f"/extension/devices/{etat['devices'][0]['id']}", headers=entetes(cle)).status_code == 200
    assert connecter(client, cle)[1].status_code == 200


def test_reessayer_la_meme_connexion_n_occupe_qu_une_place(client):
    cle = inscrire(client)
    empreinte = hashlib.sha256(b"vlx_essai").hexdigest()
    premier, second = (client.post("/extension/devices", headers=entetes(cle), json={"token_hash": empreinte, "name": "Firefox"}) for _ in range(2))
    assert premier.json()["id"] == second.json()["id"]
    autre = client.post("/extension/devices", headers=entetes(inscrire(client)), json={"token_hash": empreinte, "name": "Firefox"})
    assert (autre.status_code, autre.json()["detail"]) == (409, "DEVICE_TAKEN")


def test_changement_d_offre_garde_les_premiers_appareils(client, db):
    cle = inscrire(client, plan="pack")
    jetons = [connecter(client, cle)[0] for _ in range(5)]
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    statuts = [client.get("/alias", headers=porteur(jeton)).status_code for jeton in jetons]
    assert statuts == [200, 200, 200, 403, 403]
    assert client.get("/alias", headers=porteur(jetons[4])).json()["detail"] == "DEVICE_LIMIT"
    client.delete("/extension/session", headers=porteur(jetons[0]))
    assert client.get("/alias", headers=porteur(jetons[3])).status_code == 200


def test_deconnexion_et_revocation(client, db):
    cle = inscrire(client)
    jeton, reponse = connecter(client, cle)
    assert client.get("/key/me", headers=porteur(jeton)).status_code == 200
    client.delete(f"/extension/devices/{reponse.json()['id']}", headers=entetes(cle))
    assert client.get("/key/me", headers=porteur(jeton)).status_code == 401
    jeton, _ = connecter(client, cle)
    db.query(Key).update({Key.status: "suspended"})
    db.commit()
    assert client.delete("/extension/session", headers=porteur(jeton)).status_code == 200
    assert client.delete("/extension/session", headers=porteur("vlx_inconnu")).status_code == 200
    assert db.query(ApiToken).count() == 0


def test_un_appareil_d_un_autre_compte_reste_intouchable(client):
    _, reponse = connecter(client, inscrire(client))
    assert client.delete(f"/extension/devices/{reponse.json()['id']}", headers=entetes(inscrire(client))).status_code == 404


def test_session_prolongee_par_l_usage_puis_expiree(client, db):
    cle = inscrire(client)
    jeton, _ = connecter(client, cle)
    db.query(ApiToken).update({ApiToken.expires_at: maintenant() + timedelta(days=2)})
    db.commit()
    assert client.get("/alias", headers=porteur(jeton)).status_code == 200
    db.expire_all()
    assert db.query(ApiToken).one().expires_at > maintenant() + timedelta(days=89)
    db.query(ApiToken).update({ApiToken.expires_at: maintenant() - timedelta(seconds=1)})
    db.commit()
    assert client.get("/alias", headers=porteur(jeton)).status_code == 401
    assert client.get("/extension/devices", headers=entetes(cle)).json()["devices"] == []


@pytest.mark.parametrize("methode, chemin", [
    ("get", "/preferences"),
    ("get", "/pgp"),
    ("get", "/destinations"),
    ("get", "/account/export"),
    ("get", "/api-tokens"),
    ("get", "/extension/devices"),
    ("get", "/alias/1/blocked-senders"),
    ("post", "/alias/1/blocked-senders"),
    ("patch", "/alias/1/destination"),
    ("get", "/billing/status"),
    ("delete", "/key/me"),
])
def test_portee_limitee_aux_alias(client, methode, chemin):
    cle = inscrire(client, plan="pack")
    jeton, _ = connecter(client, cle)
    corps = {} if methode in ("get", "delete") else {"json": {"sender": "a@b.fr", "destination_id": "x"}}
    assert client.request(methode, chemin, headers=porteur(jeton), **corps).status_code in (403, 422)


def test_extension_et_cles_api_ne_se_melangent_pas(client):
    cle = inscrire(client, plan="pack")
    appareil = connecter(client, cle)[1].json()
    cree = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()
    assert [jeton["id"] for jeton in client.get("/api-tokens", headers=entetes(cle)).json()] == [cree["id"]]
    assert [item["id"] for item in client.get("/extension/devices", headers=entetes(cle)).json()["devices"]] == [appareil["id"]]
    assert client.delete(f"/api-tokens/{appareil['id']}", headers=entetes(cle)).status_code == 404
    assert client.delete(f"/extension/devices/{cree['id']}", headers=entetes(cle)).status_code == 404
    client.delete("/extension/session", headers=porteur(cree["token"]))
    assert client.get("/alias", headers=porteur(cree["token"])).status_code == 200


def test_renouveler_la_cle_deconnecte_les_extensions(client):
    cle = inscrire(client)
    jeton, _ = connecter(client, cle)
    assert client.post("/key/rotate", headers=entetes(cle), json={"key_id": nouvelle_cle()}).status_code == 200
    assert client.get("/alias", headers=porteur(jeton)).status_code == 401


@pytest.mark.parametrize("empreinte", ["", "A" * 64, "g" * 64, "a" * 63])
def test_empreinte_invalide_refusee(client, empreinte):
    reponse = client.post("/extension/devices", headers=entetes(inscrire(client)), json={"token_hash": empreinte, "name": "Chrome"})
    assert reponse.status_code == 422


@pytest.mark.parametrize("hote, attendu", [
    ("www.boutique.fr", "boutique.fr"),
    ("compte.boutique.fr.", "boutique.fr"),
    ("Shop.Example.CO.UK", "example.co.uk"),
    ("camille.github.io", "camille.github.io"),
    ("autre.github.io", "autre.github.io"),
    ("café.fr", "xn--caf-dma.fr"),
    ("192.168.1.1", None),
    ("localhost", None),
    ("co.uk", None),
    ("a b.fr", None),
    ("https://boutique.fr/", None),
    ("a..fr", None),
    ("", None),
    (None, None),
])
def test_domaine_enregistrable_du_site(hote, attendu):
    assert site_service.normalize(hote) == attendu


def test_un_site_sans_domaine_ne_bloque_pas_la_creation(client, emails):
    jeton, _ = connecter(client, compte_confirme(client, emails))
    reponse = client.post("/alias", headers=porteur(jeton), json={"site": "localhost"})
    assert reponse.status_code == 200 and reponse.json()["sites"] == []


def test_associer_corriger_et_retirer_un_site(client, emails):
    cle = compte_confirme(client, emails)
    jeton, _ = connecter(client, cle)
    alias = client.post("/alias", headers=porteur(jeton), json={"site": "a.fr"}).json()
    chemin = f"/alias/{alias['id']}/sites"
    assert client.put(chemin, headers=porteur(jeton), json={"sites": ["a.fr", "www.b.fr", "b.fr"]}).json()["sites"] == ["a.fr", "b.fr"]
    refus = client.put(chemin, headers=porteur(jeton), json={"sites": ["pas un site"]})
    assert (refus.status_code, refus.json()["detail"]) == (422, "SITE_INVALID")
    assert client.put(chemin, headers=porteur(jeton), json={"sites": [f"s{n}.fr" for n in range(11)]}).status_code == 422
    assert client.put(chemin, headers=entetes(cle), json={"sites": []}).json()["sites"] == []
    assert client.put(chemin, headers=entetes(inscrire(client)), json={"sites": []}).status_code == 404


def test_sites_chiffres_exportes_et_rechiffres(client, emails, db):
    cle = compte_confirme(client, emails)
    connecter(client, cle)
    client.post("/alias", headers=entetes(cle), json={"site": "www.boutique.fr"})
    [alias] = db.query(Alias).all()
    avant = alias.sites
    assert avant.startswith("v4:") and "boutique" not in avant
    export = client.get("/account/export", headers=entetes(cle)).json()
    assert export["aliases"][0]["sites"] == ["boutique.fr"]
    assert export["extension_devices"][0]["name"] == "Chrome sur Windows" and export["api_tokens"] == []
    reencryption_service.rotate_account_dek(db, alias.key_id)
    db.expire_all()
    assert db.query(Alias).one().sites != avant
    assert client.get("/alias", headers=entetes(cle)).json()[0]["sites"] == ["boutique.fr"]


def test_supprimer_le_compte_supprime_les_appareils(client, db):
    cle = inscrire(client)
    connecter(client, cle)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).count() == 0
    assert db.query(ApiToken).filter(ApiToken.kind == EXTENSION).count() == 0


def test_migration_reversible(client, db):
    cle = inscrire(client, plan="pack")
    client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"})
    connecter(client, cle)
    db.close()
    with migrations_rejouees_depuis("0043_points_faibles"):
        pass
    assert [ligne[0] for ligne in db.execute(text("SELECT kind FROM api_tokens")).all()] == ["api"]
