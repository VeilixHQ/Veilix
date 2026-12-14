from datetime import timedelta

import pytest

from app.core import config
from app.models.access_code import AccessCode
from app.services import beta_service
from app.services.access_service import revoke_code
from tests.conftest import code_d_acces, corps_d_inscription, entetes, inscrire, nouvelle_cle
from tests.outils_paiement import RETOUR_BETA, abonner, compte_de, inscrire_sans_code, rendre_admin, resilier

INVITATION = "lien-de-test"


@pytest.fixture
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))
    monkeypatch.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    return monkeypatch


@pytest.fixture
def beta(monkeypatch):
    reglages = {
        "BETA_PRIVATE_INVITE_TOKEN": INVITATION,
        "BETA_PRIVATE_SEATS": 2,
        "BETA_PRIVATE_OPENS_AT": None,
        "BETA_PRIVATE_SIGNUPS_CLOSE_AT": None,
        "BETA_PRIVATE_ENDS_AT": None,
        "BETA_CODE_VALID_DAYS": 7,
        "LAUNCH_AT": None,
    }
    for nom, valeur in reglages.items():
        monkeypatch.setattr(config, nom, valeur)
    return monkeypatch


def nouvel_admin(client, db):
    admin = inscrire(client, plan="pack")
    rendre_admin(db, admin)
    return admin


def test_reactivation_admin_sans_abonnement_demande_le_paiement(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_abus")
    compte = compte_de(db, cle)
    compte.status, compte.suspension_reason = "suspended", "abuse"
    db.commit()
    resilier(client, stripe, "sub_abus", identifiant, client_stripe)

    reponse = client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(nouvel_admin(client, db)))
    assert reponse.status_code == 200
    assert reponse.json() == {"status": "pending_payment"}
    assert compte_de(db, cle).status == "pending_payment"
    assert client.get("/alias", headers=entetes(cle)).status_code == 402


def test_reactivation_admin_avec_abonnement_en_cours_rend_l_acces(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, _ = abonner(client, db, stripe, cle, "sub_ok")
    compte = compte_de(db, cle)
    compte.status, compte.suspension_reason = "suspended", "abuse"
    db.commit()

    reponse = client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(nouvel_admin(client, db)))
    assert reponse.json() == {"status": "active"}
    assert client.get("/alias", headers=entetes(cle)).status_code == 200


def test_retour_beta_apres_resiliation_ne_rend_pas_le_pack(client, db, beta, lance, stripe, emails):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    assert beta_service.tick(db)["payment_requested"] == 1
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_essai", offre="pack", statut="trialing")
    echeance = compte_de(db, cle).feedback_due_at
    beta_service.tick(db, echeance + timedelta(hours=1))
    assert beta_service.tick(db, echeance + timedelta(hours=50))["suspended"] == 1
    resilier(client, stripe, "sub_essai", identifiant, client_stripe)
    emails.clear()

    assert client.post("/beta/feedback", headers=entetes(cle), json=RETOUR_BETA).status_code == 200
    assert compte_de(db, cle).status == "pending_payment"
    assert client.get("/alias", headers=entetes(cle)).status_code == 402
    assert not [e for e in emails if "réactivé" in e["subject"]]


def test_retour_beta_ancien_code_public_sans_abonnement(client, db, beta, lance, stripe, emails):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("public"))).status_code == 200
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_pub", statut="trialing")
    echeance = compte_de(db, cle).feedback_due_at
    beta_service.send_reminders(db, echeance + timedelta(hours=1))
    assert beta_service.suspend_overdue(db, echeance + timedelta(hours=50)) == 1
    resilier(client, stripe, "sub_pub", identifiant, client_stripe)

    assert client.post("/beta/feedback", headers=entetes(cle), json=RETOUR_BETA).status_code == 200
    assert compte_de(db, cle).status == "pending_payment"


def test_retour_beta_avant_le_lancement_reactive_le_testeur(client, db, beta, emails):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    echeance = compte_de(db, cle).feedback_due_at
    beta_service.send_reminders(db, echeance + timedelta(hours=1))
    assert beta_service.suspend_overdue(db, echeance + timedelta(hours=50)) == 1

    assert client.post("/beta/feedback", headers=entetes(cle), json=RETOUR_BETA).status_code == 200
    assert compte_de(db, cle).status == "active"


def test_testeur_revoque_puis_retabli_doit_payer_au_lancement(client, db, monkeypatch, stripe):
    lancement = beta_service.now_utc() + timedelta(days=1)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    identifiant = compte_de(db, cle).id
    revoke_code(db, code_id=db.query(AccessCode).one().id)
    reponse = client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(nouvel_admin(client, db)))
    assert reponse.json() == {"status": "active"}

    beta_service.tick(db, lancement + timedelta(days=30))
    assert compte_de(db, cle).status == "pending_payment"


def _redemarrer_avec_admins(monkeypatch, admins):
    from fastapi.testclient import TestClient

    from app import plans
    from app.main import app
    from app.routes import admin

    monkeypatch.setattr(plans, "ADMIN_KEYS", admins)
    monkeypatch.setattr(admin, "ADMIN_KEYS", admins)
    return TestClient(app)


def test_cle_retiree_des_admins_perd_le_pack_gratuit_et_ses_jetons(emails, db, monkeypatch, stripe, lance):
    from app.core.keys import stored_key_id

    cle = nouvelle_cle()
    with _redemarrer_avec_admins(monkeypatch, {stored_key_id(cle)}) as client:
        assert client.post("/key/verify", json={"key_id": cle}).json()["plan"] == "admin"
        jeton = client.post("/api-tokens", headers=entetes(cle), json={"name": "script"}).json()["token"]
        assert client.post("/alias", headers=entetes(cle), json={"destination_email": "admin@example.com"}).status_code == 200

    with _redemarrer_avec_admins(monkeypatch, set()) as client:
        assert client.get("/admin/beta", headers=entetes(cle)).status_code == 404
        compte = compte_de(db, cle)
        compte.terms_accepted_at = beta_service.now_utc() - timedelta(days=30)
        db.commit()
        beta_service.tick(db)
        compte = compte_de(db, cle)
        assert (compte.is_admin, compte.status, compte.plan) == (False, "pending_payment", "pro")
        assert client.get("/alias", headers={"Authorization": f"Bearer {jeton}"}).status_code == 401
        assert client.get("/alias", headers=entetes(cle)).status_code == 402


def test_cle_retiree_des_admins_garde_un_abonnement_paye(emails, db, monkeypatch, stripe, lance):
    from app.core.keys import stored_key_id

    cle = nouvelle_cle()
    with _redemarrer_avec_admins(monkeypatch, {stored_key_id(cle)}) as client:
        client.post("/key/verify", json={"key_id": cle})
    compte = compte_de(db, cle)
    compte.subscription_status, compte.stripe_subscription_id = "active", "sub_admin"
    db.commit()
    with _redemarrer_avec_admins(monkeypatch, set()) as client:
        assert compte_de(db, cle).status == "active"
        assert client.get("/alias", headers=entetes(cle)).status_code == 200


def test_passage_admin_pendant_le_planificateur_n_envoie_rien_en_double(client, db, emails, stripe, monkeypatch):
    import threading

    from app.core import scheduler
    from app.services import email_service

    monkeypatch.setattr(config, "LAUNCH_AT", None)
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", None)
    assert client.post("/launch/signup", json={"email": "attente@example.com", "consent": True}).status_code == 202
    admin = nouvel_admin(client, db)
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))
    monkeypatch.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)

    ouvertures = []
    envoi_commence = threading.Event()
    admin_a_repondu = threading.Event()

    def envoi_lent(adresse, *args, **kwargs):
        ouvertures.append(adresse)
        envoi_commence.set()
        admin_a_repondu.wait(timeout=10)

    monkeypatch.setattr(email_service, "send_launch_open", envoi_lent)
    planificateur = threading.Thread(target=scheduler.run_once)
    planificateur.start()
    assert envoi_commence.wait(timeout=10)
    reponse = client.post("/admin/beta/tick", headers=entetes(admin))
    admin_a_repondu.set()
    planificateur.join(timeout=20)

    assert reponse.status_code == 409
    assert reponse.json() == {"detail": "TICK_IN_PROGRESS"}
    assert ouvertures == ["attente@example.com"]


def test_passage_admin_hors_planificateur_execute_les_taches(client, db, emails):
    reponse = client.post("/admin/beta/tick", headers=entetes(nouvel_admin(client, db)))
    assert reponse.status_code == 200
    assert "payment_requested" in reponse.json()


def test_suppression_du_compte_resilie_tous_les_abonnements_du_client(client, db, lance, stripe):
    from tests.outils_paiement import PRIX, envoyer_evenement

    cle = inscrire_sans_code(client)
    for _ in range(2):
        assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    compte = compte_de(db, cle)
    identifiant, client_stripe = compte.id, compte.stripe_customer_id
    for abonnement in ("sub_a", "sub_b"):
        stripe.abonnement(abonnement, client_stripe, PRIX["pro_mensuel"], statut="active")
        evenement = {"client_reference_id": str(identifiant), "customer": client_stripe, "subscription": abonnement}
        envoyer_evenement(client, "checkout.session.completed", evenement)
    stripe.abonnement("sub_ancien", client_stripe, PRIX["pro_mensuel"], statut="canceled")

    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    resilies = {chemin for methode, chemin, _ in stripe.appels if methode == "DELETE"}
    assert resilies == {"subscriptions/sub_a", "subscriptions/sub_b"}


def test_nouvelle_session_de_paiement_expire_la_precedente(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    for _ in range(2):
        assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    assert [s["status"] for s in stripe.sessions.values()] == ["expired", "open"]
