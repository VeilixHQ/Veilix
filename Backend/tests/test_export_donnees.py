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


def test_export_contient_le_contact_les_conditions_et_les_jetons(client):
    cle = inscrire(client, contact_email="contact.reel@example.com", plan="pack")
    jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()
    donnees = client.get("/account/export", headers=entetes(cle)).json()
    assert donnees["account"]["contact_email"] == "contact.reel@example.com"
    assert donnees["account"]["terms_version"]
    assert donnees["account"]["terms_accepted_at"]
    [exporte] = donnees["api_tokens"]
    assert exporte["name"] == "script"
    assert exporte["prefix"] == jeton["prefix"]
    assert exporte["expires_at"]
    assert jeton["token"] not in json.dumps(donnees)


def test_export_contient_les_correspondants_les_domaines_et_les_retours(client, db, monkeypatch):
    from datetime import datetime

    from app.core import config
    from app.models.alias import Alias
    from app.models.key import Key
    from app.services import beta_service, reply_service

    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", True)
    cle = inscrire(client, plan="pack")
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "alice@example.com"}).json()
    ligne = db.get(Alias, alias["id"])
    reply_service.reply_address(db, ligne, "jean.dupont@exemple.org")
    ligne.leak_detected_at = datetime(2026, 12, 1, 10, 0)
    db.commit()
    from app.services import domain_service

    monkeypatch.setattr(domain_service, "_mailgun_request", lambda *args, **kwargs: {})
    assert client.post("/domains", headers=entetes(cle), json={"domain": "boutique-export.fr"}).status_code == 200
    key = db.query(Key).one()
    key.stripe_customer_id = "cus_export"
    db.commit()
    beta_service.submit_feedback(db, key, {"features_tried": [], "alias_lifecycle": "oui", "forwarding_ok": "oui", "problem": "rien", "unclear": "", "recommend": 9, "recommend_why": ""})

    donnees = client.get("/account/export", headers=entetes(cle)).json()
    [exporte] = donnees["aliases"]
    assert exporte["correspondents"] == ["jean.dupont@exemple.org"]
    assert exporte["leak_detected_at"].startswith("2026-12-01")
    [domaine] = donnees["domains"]
    assert domaine["domain"] == "boutique-export.fr" and domaine["verified"] is False and domaine["catch_all"] is False
    assert donnees["billing"]["customer_id"] == "cus_export"
    [retour] = donnees["beta_feedback"]
    assert retour["answers"]["problem"] == "rien"
    assert cle not in json.dumps(donnees)
