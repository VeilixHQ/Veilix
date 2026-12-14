from datetime import timedelta

import pytest

from app.core import config
from app.core.keys import stored_key_id
from app.models.key import Key
from app.services import beta_service, launch_service
from app.services.access_service import badges_for
from tests.conftest import entetes, inscrire, nouvelle_cle


@pytest.fixture
def beta_publique(monkeypatch):
    maintenant = beta_service.now_utc()
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", maintenant - timedelta(minutes=5))
    monkeypatch.setattr(config, "LAUNCH_AT", maintenant + timedelta(days=20))
    monkeypatch.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    return monkeypatch


def inscrire_sans_code(client):
    cle = nouvelle_cle()
    return cle, client.post("/key/register", json={"key_id": cle, "accept_terms": True})


def cle_en_base(db, cle):
    db.expire_all()
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def test_fermee_avant_la_date_de_beta_publique(client, monkeypatch, stripe):
    maintenant = beta_service.now_utc()
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", maintenant + timedelta(days=1))
    monkeypatch.setattr(config, "LAUNCH_AT", maintenant + timedelta(days=20))
    statut = client.get("/beta/status").json()
    assert statut["stage"] == "closed" and statut["signup_open"] is False
    assert inscrire_sans_code(client)[1].status_code == 403


def test_ouverte_avec_l_essai_de_14_jours(client, db, beta_publique, stripe):
    statut = client.get("/beta/status").json()
    assert statut["stage"] == "public_beta"
    assert statut["signup_open"] is True
    assert statut["public"]["open"] is True
    assert statut["public_beta_at"] is not None

    cle, reponse = inscrire_sans_code(client)
    assert reponse.status_code == 200
    assert reponse.json()["status"] == "pending_payment"
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 200
    assert stripe.derniere_session()["subscription_data[trial_period_days]"] == "14"


def test_badge_eclaireur_pendant_la_beta_publique_seulement(client, db, beta_publique, stripe):
    cle, _ = inscrire_sans_code(client)
    assert {"id": "eclaireur", "number": None} in badges_for(db, cle_en_base(db, cle))

    beta_publique.setattr(config, "PUBLIC_BETA_AT", beta_service.now_utc() - timedelta(days=30))
    beta_publique.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(days=1))
    assert launch_service.stage(beta_service.now_utc()) == "launched"
    cle_apres, _ = inscrire_sans_code(client)
    assert badges_for(db, cle_en_base(db, cle_apres)) == []


def test_liste_d_attente_prevenue_a_l_ouverture_de_la_beta_publique(client, db, beta_publique, stripe, emails, monkeypatch):
    beta_publique.setattr(config, "PUBLIC_BETA_AT", beta_service.now_utc() + timedelta(days=1))
    assert client.post("/launch/signup", json={"email": "attente@example.com", "consent": True}).status_code in (200, 201, 202)
    assert "attente@example.com" in [e["to"] for e in emails]
    assert launch_service.notify_launch(db, beta_service.now_utc()) == 0

    beta_publique.setattr(config, "PUBLIC_BETA_AT", beta_service.now_utc() - timedelta(minutes=1))
    assert launch_service.notify_launch(db, beta_service.now_utc()) == 1
    assert emails[-1]["subject"] == "La bêta publique de Veilix est ouverte"
    assert launch_service.count(db) == 0


def test_tableau_admin_suit_la_beta_publique(client, db, beta_publique, stripe):
    admin = inscrire(client)
    db.query(Key).filter(Key.key_id == stored_key_id(admin)).update({Key.is_admin: True})
    db.commit()
    for _ in range(2):
        inscrire_sans_code(client)
    vue = client.get("/admin/beta", headers=entetes(admin)).json()
    assert vue["launch"]["stage"] == "public_beta"
    assert vue["public_beta"]["open"] is True
    assert vue["public_beta"]["signups"] == 2
    assert vue["public_beta"]["awaiting_card"] == 2
    assert vue["public_beta"]["paying"] == 0


def test_inscription_ouverte_ne_revele_pas_une_adresse_deja_connue(client, db, beta_publique, stripe):
    corps = {"accept_terms": True, "contact_email": "meme@example.com"}
    premiere = client.post("/key/register", json={**corps, "key_id": nouvelle_cle()})
    doublon = client.post("/key/register", json={**corps, "key_id": nouvelle_cle()})
    assert premiere.status_code == doublon.status_code == 200
