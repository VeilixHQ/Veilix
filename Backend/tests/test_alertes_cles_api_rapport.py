from datetime import datetime, timedelta, timezone

import pytest

from app.core.encryption import hash_email
from app.models.alias import Alias
from app.models.alias_sender import AliasSender
from app.models.api_token import ApiToken
from app.models.key import Key
from app.services import digest_service, leak_service
from tests.conftest import entetes, inscrire, jeton_de, lien_de_confirmation
from tests.test_reception_et_reponses import recevoir


def maintenant():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def alias_confirme(client, emails, plan="pack"):
    cle = inscrire(client, plan=plan)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[0]))})
    emails.clear()
    return cle, alias


def vieillir(db, alias_id, jours=10):
    db.query(Alias).filter(Alias.id == alias_id).update({Alias.created_at: maintenant() - timedelta(days=jours)})
    db.commit()


@pytest.mark.parametrize("expediteur, attendu", [
    ("a@news.boutique.fr", "boutique.fr"),
    ("a@mail.shop.co.uk", "shop.co.uk"),
    ("a@localhost", None),
    ("a@boutique.com.ar", "boutique.com.ar"),
    ("a@projet.github.io", "projet.github.io"),
    ("a@News.Boutique.FR.", "boutique.fr"),
])
def test_domaine_enregistrable(expediteur, attendu):
    assert leak_service.registrable_domain(expediteur) == attendu


def test_domaines_distincts_sous_un_suffixe_a_plusieurs_niveaux():
    assert leak_service.registrable_domain("a@boutique.com.ar") != leak_service.registrable_domain("b@autre.com.ar")


def test_alerte_quand_un_nouveau_domaine_ecrit_apres_l_apprentissage(client, emails, db):
    cle, alias = alias_confirme(client, emails)
    recevoir(client, alias["alias_email"], expediteur="Boutique <news@boutique.fr>")
    vieillir(db, alias["id"])
    emails.clear()
    recevoir(client, alias["alias_email"], expediteur="Inconnu <promo@revendeur.com>")
    assert emails[0]["subject"].startswith("[Expéditeur inhabituel] ")
    assert "revendeur.com" in emails[0]["text"]
    donnees = next(a for a in client.get("/alias", headers=entetes(cle)).json() if a["id"] == alias["id"])
    assert donnees["leak_detected_at"]


def test_pas_d_alerte_pendant_l_apprentissage_ni_pour_un_domaine_connu(client, emails, db):
    cle, alias = alias_confirme(client, emails)
    recevoir(client, alias["alias_email"], expediteur="Boutique <news@boutique.fr>")
    recevoir(client, alias["alias_email"], expediteur="Partenaire <x@mailing.net>")
    vieillir(db, alias["id"])
    recevoir(client, alias["alias_email"], expediteur="Boutique <factures@sav.boutique.fr>")
    assert not any(e["subject"].startswith("[Expéditeur inhabituel]") for e in emails)


@pytest.mark.parametrize("expediteur, ancien_domaine, domaine", [
    ("Ministère <info@ministere.gov.au>", "gov.au", "ministere.gov.au"),
    ("Boutique <news@toko.co.id>", "co.id", "toko.co.id"),
    ("Tienda <ventas@tienda.com.ar>", "com.ar", "tienda.com.ar"),
])
def test_expediteur_appris_avec_l_ancienne_regle_reste_connu(client, emails, db, expediteur, ancien_domaine, domaine):
    cle, alias = alias_confirme(client, emails)
    db.add(AliasSender(alias_id=alias["id"], domain_hmac=hash_email(f"sender-domain:{ancien_domaine}")))
    db.commit()
    vieillir(db, alias["id"])
    assert recevoir(client, alias["alias_email"], expediteur=expediteur).json() == {"status": "forwarded"}
    assert emails and not any(e["subject"].startswith("[Expéditeur inhabituel]") for e in emails)
    db.expire_all()
    connus = [ligne.domain_hmac for ligne in db.query(AliasSender).filter(AliasSender.alias_id == alias["id"]).all()]
    assert connus == [hash_email(f"sender-domain:{domaine}")]
    donnees = next(a for a in client.get("/alias", headers=entetes(cle)).json() if a["id"] == alias["id"])
    assert not donnees["leak_detected_at"]


def test_alerte_desactivable_et_reservee_au_pack(client, emails, db):
    cle, alias = alias_confirme(client, emails, plan="pro")
    recevoir(client, alias["alias_email"], expediteur="Boutique <news@boutique.fr>")
    vieillir(db, alias["id"])
    emails.clear()
    recevoir(client, alias["alias_email"], expediteur="Inconnu <promo@revendeur.com>")
    assert not emails[0]["subject"].startswith("[Expéditeur inhabituel]")


def test_ignorer_l_alerte(client, emails, db):
    cle, alias = alias_confirme(client, emails)
    recevoir(client, alias["alias_email"], expediteur="Boutique <news@boutique.fr>")
    vieillir(db, alias["id"])
    recevoir(client, alias["alias_email"], expediteur="Inconnu <promo@revendeur.com>")
    reponse = client.post(f"/alias/{alias['id']}/leak/dismiss", headers=entetes(cle))
    assert reponse.json()["leak_detected_at"] is None


def test_preferences_enregistrees(client):
    cle = inscrire(client, plan="pack")
    assert client.get("/preferences", headers=entetes(cle)).json()["leak_alerts"] is True
    reponse = client.patch("/preferences", headers=entetes(cle), json={"leak_alerts": False, "weekly_digest": True})
    assert reponse.json()["leak_alerts"] is False and reponse.json()["weekly_digest"] is True


def test_cle_api_creee_utilisable_puis_revoquee(client, db, emails):
    cle = inscrire(client, plan="pack")
    assert client.post("/destinations", headers=entetes(cle), json={"email": "alice@example.com"}).status_code == 200
    client.post("/destination/confirm", json={"token": jeton_de(lien_de_confirmation(emails[-1]))})
    cree = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()
    jeton = cree["token"]
    assert jeton.startswith("vlx_") and cree["prefix"] == jeton[:12]
    assert jeton not in db.query(ApiToken).one().token_hash
    bearer = {"Authorization": f"Bearer {jeton}"}
    assert client.post("/alias", headers=bearer, json={"destination_email": "alice@example.com"}).status_code == 200
    assert len(client.get("/alias", headers=bearer).json()) == 1
    assert client.post("/api-tokens", headers=bearer, json={"name": "x"}).status_code == 403
    client.delete(f"/api-tokens/{cree['id']}", headers=entetes(cle))
    assert client.get("/alias", headers=bearer).status_code == 401


def test_cle_api_reservee_au_pack(client, db):
    cle = inscrire(client, plan="pack")
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()["token"]
    assert client.post("/api-tokens", headers=entetes(inscrire(client, plan="pro")), json={"name": "x"}).json()["detail"] == "PACK_REQUIRED"
    db.query(Key).update({Key.plan: "pro"})
    db.commit()
    assert client.get("/alias", headers={"Authorization": f"Bearer {jeton}"}).status_code == 403


def test_jeton_invalide_refuse(client):
    assert client.get("/alias", headers={"Authorization": "Bearer vlx_inconnu"}).status_code == 401
    assert client.get("/alias", headers={"Authorization": "Basic abc"}).status_code == 422


def test_rapport_hebdomadaire(client, emails, db):
    cle, alias = alias_confirme(client, emails)
    client.patch("/preferences", headers=entetes(cle), json={"weekly_digest": True})
    recevoir(client, alias["alias_email"])
    client.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(cle), json={"sender": "spam@pub.fr"})
    recevoir(client, alias["alias_email"], expediteur="Pub <spam@pub.fr>")
    emails.clear()
    assert digest_service.send_due(db) == 0
    plus_tard = maintenant() + timedelta(days=8)
    assert digest_service.send_due(db, plus_tard) == 1
    rapport = emails[0]
    assert rapport["to"] == "alice@example.com"
    assert "1 e-mail(s) transféré(s)" in rapport["text"] and "1 e-mail(s) bloqué(s)" in rapport["text"]
    assert digest_service.send_due(db, plus_tard + timedelta(days=1)) == 0


ROUTES_RESERVEES_A_LA_CLE = [
    ("get", "/recovery", None),
    ("post", "/recovery", {"kind": "file", "lookup_id": "r" * 24, "sealed_secret": "vrk1:" + "s" * 48}),
    ("delete", "/recovery/{moyen}", None),
    ("delete", "/key/me", None),
    ("get", "/account/export", None),
    ("get", "/billing/status", None),
    ("post", "/billing/checkout", {"plan": "pro", "interval": "monthly"}),
    ("post", "/billing/portal", None),
    ("get", "/billing/retractation", None),
    ("post", "/billing/retractation", {"name": "Camille Martin", "email": "camille@example.com"}),
    ("get", "/admin/beta", None),
    ("get", "/api-tokens", None),
    ("post", "/api-tokens", {"name": "x"}),
    ("delete", "/api-tokens/{jeton}", None),
]


@pytest.mark.parametrize("methode, chemin, corps", ROUTES_RESERVEES_A_LA_CLE)
def test_jeton_api_refuse_sur_les_routes_reservees_a_la_cle(client, db, stripe, methode, chemin, corps):
    from app.models.recovery import RecoveryMethod

    cle = inscrire(client, plan="pack")
    db.query(Key).update({Key.is_admin: True, Key.stripe_customer_id: "cus_1"})
    db.commit()
    cree = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()
    moyen = client.post("/recovery", headers=entetes(cle), json={"kind": "file", "lookup_id": "m" * 24, "sealed_secret": "vrk1:" + "p" * 48}).json()
    bearer = {"Authorization": f"Bearer {cree['token']}"}
    assert client.get("/alias", headers=bearer).status_code == 200

    reponse = client.request(methode.upper(), chemin.format(moyen=moyen["id"], jeton=cree["id"]), headers=bearer, json=corps)
    detail = reponse.json()["detail"]
    entete_exigee = reponse.status_code == 422 and [erreur["loc"] for erreur in detail] == [["header", "X-Veilix-Key-Id"]]
    assert entete_exigee or (reponse.status_code, detail) == (403, "KEY_REQUIRED"), reponse.text
    db.expire_all()
    assert db.query(Key).count() == 1
    assert db.query(RecoveryMethod).count() == 1
    assert db.query(ApiToken).count() == 1
    assert not [appel for appel in stripe.appels if appel[1] in ("checkout/sessions", "billing_portal/sessions")]


def test_limite_quotidienne_partagee_entre_cles_api_et_identifiant(client, monkeypatch):
    from app.core import rate_limit

    monkeypatch.setattr(rate_limit, "DAILY_LIMIT", 4)
    cle = inscrire(client, plan="pack")
    jetons = [client.post("/api-tokens", headers=entetes(cle), json={"name": f"Script {n}"}).json()["token"] for n in range(2)]
    premier, second = ({"Authorization": f"Bearer {jeton}"} for jeton in jetons)
    assert client.patch("/alias/999999/disable", headers=premier).status_code == 404
    assert client.patch("/alias/999999/disable", headers=second).status_code == 404
    assert client.patch("/alias/999999/disable", headers=premier).status_code == 429
    assert client.patch("/alias/999999/enable", headers=entetes(cle)).status_code == 429
    assert client.patch("/alias/999999/disable", headers=entetes(cle)).status_code == 404


@pytest.mark.parametrize("methode, chemin", [
    ("get", "/recovery"),
    ("post", "/recovery"),
    ("delete", "/recovery/1"),
    ("get", "/api-tokens"),
    ("post", "/api-tokens"),
    ("delete", "/api-tokens/1"),
])
def test_cle_api_refusee_sur_les_routes_reservees_a_la_cle(client, methode, chemin):
    cle = inscrire(client, plan="pack")
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "Script"}).json()["token"]
    reponse = client.request(methode.upper(), chemin, headers={"Authorization": f"Bearer {jeton}"}, json={})
    assert reponse.status_code == 403
    assert reponse.json()["detail"] == "KEY_REQUIRED"
