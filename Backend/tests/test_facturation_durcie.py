from datetime import timedelta

import pytest

from app.core import config
from app.models.access_code import AccessCode
from app.services import beta_service
from app.services.access_service import revoke_code
from tests.conftest import code_d_acces, corps_d_inscription, entetes, inscrire, nouvelle_cle
from tests.outils_paiement import RETOUR_BETA, abonner, changer_statut, compte_de, inscrire_sans_code, rendre_admin, resilier
from tests.test_liste_lancement import inscrire_et_confirmer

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
    inscrire_et_confirmer(client, emails, "attente@example.com")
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
    for formule in ("monthly", "yearly"):
        assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": formule}).status_code == 200
    assert [s["status"] for s in stripe.sessions.values()] == ["expired", "open"]


def _inscrit_depuis_presque_sept_jours(client, db):
    cle = inscrire_sans_code(client)
    compte = compte_de(db, cle)
    compte.terms_accepted_at = beta_service.now_utc() - timedelta(days=7, minutes=-10)
    db.commit()
    return cle


def test_purge_epargne_un_compte_dont_la_session_de_paiement_est_ouverte(client, db, lance, stripe):
    from tests.outils_paiement import PRIX, envoyer_evenement

    cle = _inscrit_depuis_presque_sept_jours(client, db)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"}).status_code == 200
    compte = compte_de(db, cle)
    assert beta_service.tick(db, beta_service.now_utc() + timedelta(minutes=20))["abandoned_signups"] == 0

    stripe.abonnement("sub_paye", compte.stripe_customer_id, PRIX["pro_annuel"], statut="trialing")
    evenement = {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_paye"}
    assert envoyer_evenement(client, "checkout.session.completed", evenement).json() == {"status": "updated"}
    assert compte_de(db, cle).status == "active"


def test_purge_supprime_le_compte_une_fois_la_session_close(client, db, lance, stripe):
    from app.core.keys import stored_key_id
    from app.models.key import Key

    cle = _inscrit_depuis_presque_sept_jours(client, db)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"}).status_code == 200
    for session in stripe.sessions.values():
        session["status"] = "expired"
    assert beta_service.tick(db, beta_service.now_utc() + timedelta(minutes=20))["abandoned_signups"] == 1
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


def test_suppression_du_compte_expire_la_session_de_paiement_ouverte(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"}).status_code == 200
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert [s["status"] for s in stripe.sessions.values()] == ["expired"]


def test_paiement_recu_pour_un_compte_supprime_est_resilie_et_rembourse(client, db, lance, stripe):
    from tests.outils_paiement import PRIX, envoyer_evenement

    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"}).status_code == 200
    compte = compte_de(db, cle)
    identifiant, client_stripe = compte.id, compte.stripe_customer_id
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204

    stripe.abonnement("sub_tardif", client_stripe, PRIX["pro_annuel"], statut="active")
    stripe.facture_payee("sub_tardif", intention="pi_tardif")
    evenement = {"client_reference_id": str(identifiant), "customer": client_stripe, "subscription": "sub_tardif"}
    assert envoyer_evenement(client, "checkout.session.completed", evenement).json() == {"status": "canceled"}
    assert stripe.abonnements["sub_tardif"]["status"] == "canceled"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_tardif"]

    assert envoyer_evenement(client, "checkout.session.completed", evenement).json() == {"status": "canceled"}
    assert [r["idempotence"] for r in stripe.remboursements] == ["veilix-refund-in_1"]


def test_place_du_pack_rendue_quand_l_abonnement_se_termine(client, db, lance, stripe):
    from app.services import pack_service

    for numero, fin in enumerate(("canceled", "unpaid", "incomplete_expired")):
        cle = inscrire_sans_code(client, contact=f"acheteur{numero}@example.com")
        identifiant, client_stripe = abonner(client, db, stripe, cle, f"sub_{numero}", offre="pack")
        assert compte_de(db, cle).founder_number is not None
        changer_statut(client, stripe, f"sub_{numero}", identifiant, client_stripe, fin)
        compte = compte_de(db, cle)
        assert (compte.founder_number, compte.plan, compte.status) == (None, "pro", "pending_payment")
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL


def test_place_du_pack_conservee_pendant_un_impaye(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_retard", offre="pack")
    changer_statut(client, stripe, "sub_retard", identifiant, client_stripe, "past_due")
    assert compte_de(db, cle).founder_number == 1


def test_testeur_qui_ne_paie_pas_libere_sa_place_apres_le_delai(client, db, stripe, monkeypatch):
    from app.services import billing_service, pack_service

    lancement = beta_service.now_utc() - timedelta(days=60)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    assert billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=1)) == 1
    assert beta_service.tick(db, lancement + timedelta(days=config.PACK_SEAT_HOLD_DAYS - 1))["pack_seats_released"] == 0
    assert compte_de(db, cle).founder_number == 1
    assert beta_service.tick(db, lancement + timedelta(days=config.PACK_SEAT_HOLD_DAYS + 1))["pack_seats_released"] == 1
    compte = compte_de(db, cle)
    assert (compte.founder_number, compte.status) == (None, "pending_payment")
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL


def test_pack_paye_apres_epuisement_resilie_et_rembourse(client, db, lance, stripe, emails):
    from app.core.keys import stored_key_id
    from app.models.key import Key
    from app.services import pack_service
    from tests.outils_paiement import PRIX, envoyer_evenement

    for numero in range(1, pack_service.PACK_TOTAL):
        db.add(Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero))
    db.commit()
    premier = inscrire_sans_code(client, contact="premier@example.com")
    second = inscrire_sans_code(client, contact="second@example.com")
    for cle in (premier, second):
        assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"}).status_code == 200
    emails.clear()
    for cle, abonnement in ((premier, "sub_premier"), (second, "sub_second")):
        compte = compte_de(db, cle)
        stripe.abonnement(abonnement, compte.stripe_customer_id, PRIX["pack"], statut="active")
        stripe.facture_payee(abonnement, intention=f"pi_{abonnement}")
        evenement = {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": abonnement}
        assert envoyer_evenement(client, "checkout.session.completed", evenement).json() == {"status": "updated"}

    assert compte_de(db, premier).plan == "pack"
    perdant = compte_de(db, second)
    assert (perdant.plan, perdant.status, perdant.subscription_status, perdant.founder_number) == ("pro", "pending_payment", "canceled", None)
    assert stripe.abonnements["sub_premier"]["status"] == "active"
    assert stripe.abonnements["sub_second"]["status"] == "canceled"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_sub_second"]
    avis = [e for e in emails if e["to"] == "second@example.com"]
    assert len(avis) == 1 and "rembours" in avis[0]["text"] and "refund" in avis[0]["text"]


def test_impaye_dont_la_periode_est_finie_depuis_longtemps_ne_donne_plus_acces(client, db, lance, stripe):
    import time

    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_impaye", statut="trialing")
    stripe.abonnements["sub_impaye"]["items"]["data"][0]["current_period_end"] = int(time.time()) - 180 * 86400
    changer_statut(client, stripe, "sub_impaye", identifiant, client_stripe, "past_due")
    assert compte_de(db, cle).subscription_status == "past_due"
    assert client.get("/alias", headers=entetes(cle)).status_code == 402


def test_impaye_tolere_pendant_le_delai_de_grace_puis_coupe(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_retard", statut="active")
    stripe.abonnements["sub_retard"]["items"]["data"][0]["current_period_end"] += 365 * 86400
    changer_statut(client, stripe, "sub_retard", identifiant, client_stripe, "past_due")
    assert client.get("/alias", headers=entetes(cle)).status_code == 200

    maintenant = beta_service.now_utc()
    assert beta_service.tick(db, maintenant + timedelta(days=config.PAST_DUE_GRACE_DAYS - 1))["past_due_expired"] == 0
    assert client.get("/alias", headers=entetes(cle)).status_code == 200
    assert beta_service.tick(db, maintenant + timedelta(days=config.PAST_DUE_GRACE_DAYS, minutes=1))["past_due_expired"] == 1
    assert client.get("/alias", headers=entetes(cle)).status_code == 402
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 409

    changer_statut(client, stripe, "sub_retard", identifiant, client_stripe, "active")
    compte = compte_de(db, cle)
    assert (compte.status, compte.past_due_since) == ("active", None)


def test_impaye_compte_depuis_le_debut_de_la_periode_impayee(client, db, lance, stripe):
    import time

    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_ancien_retard", statut="active")
    element = stripe.abonnements["sub_ancien_retard"]["items"]["data"][0]
    element["current_period_start"] = int(time.time()) - (config.PAST_DUE_GRACE_DAYS + 2) * 86400
    element["current_period_end"] = int(time.time()) + 300 * 86400
    changer_statut(client, stripe, "sub_ancien_retard", identifiant, client_stripe, "past_due")
    assert client.get("/alias", headers=entetes(cle)).status_code == 402


def _testeur_revoque(client, db, emails, adresse="fraudeur@example.com"):
    import re

    assert client.post("/beta/signup", json={"email": adresse, "consent": True, "invitation": INVITATION}).status_code == 202
    code = re.search(r"VEILIX-PRIV-[A-Z0-9]{5}-[A-Z0-9]{5}", emails[-1]["text"]).group(0)
    cle = nouvelle_cle()
    corps = corps_d_inscription(cle, code)
    del corps["contact_email"]
    assert client.post("/key/register", json=corps).status_code == 200
    revoke_code(db, code_id=db.query(AccessCode).one().id)
    return cle


def test_testeur_revoque_ne_se_reinscrit_pas_apres_suppression(client, beta, emails, db):
    from app.models.beta import BetaSignup

    cle = _testeur_revoque(client, db, emails)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    restes = db.query(BetaSignup).all()
    assert [(r.status, r.email) for r in restes] == [("revoked", None)]
    assert db.query(AccessCode).one().status == "revoked"

    emails.clear()
    for adresse in ("fraudeur@example.com", "Fraudeur@Example.com"):
        assert client.post("/beta/signup", json={"email": adresse, "consent": True, "invitation": INVITATION}).status_code == 202
    assert [e for e in emails if "VEILIX-PRIV-" in e["text"]] == []


def test_testeur_revoque_par_code_manuel_ne_se_reinscrit_pas(client, beta, emails, db):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"), "manuel@example.com")).status_code == 200
    revoke_code(db, code_id=db.query(AccessCode).one().id)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204

    emails.clear()
    assert client.post("/beta/signup", json={"email": "manuel@example.com", "consent": True, "invitation": INVITATION}).status_code == 202
    assert [e for e in emails if "VEILIX-PRIV-" in e["text"]] == []


def test_testeur_ordinaire_peut_revenir_apres_suppression(client, beta, emails, db):
    import re

    assert client.post("/beta/signup", json={"email": "honnete@example.com", "consent": True, "invitation": INVITATION}).status_code == 202
    code = re.search(r"VEILIX-PRIV-[A-Z0-9]{5}-[A-Z0-9]{5}", emails[-1]["text"]).group(0)
    cle = nouvelle_cle()
    corps = corps_d_inscription(cle, code)
    del corps["contact_email"]
    assert client.post("/key/register", json=corps).status_code == 200
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    emails.clear()
    assert client.post("/beta/signup", json={"email": "honnete@example.com", "consent": True, "invitation": INVITATION}).status_code == 202
    assert [e for e in emails if "VEILIX-PRIV-" in e["text"]]


def test_admin_inscrit_avec_un_code_prive_garde_l_administration_au_lancement(client, db, stripe, monkeypatch, emails):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=1))
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"), "admin@example.com")).status_code == 200
    rendre_admin(db, cle)
    testeur = inscrire(client, plan=None)

    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=1))
    emails.clear()
    assert beta_service.tick(db)["payment_requested"] == 1
    assert compte_de(db, cle).status == "active"
    assert compte_de(db, testeur).status == "pending_payment"
    assert client.get("/admin/beta", headers=entetes(cle)).status_code == 200
    assert [e["to"] for e in emails if "carte" in e["subject"]] != ["admin@example.com"]


def test_ancien_payeur_par_code_public_conserve_apres_resiliation(client, db, lance, stripe):
    from app.core.keys import stored_key_id
    from app.models.key import Key

    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("public"))).status_code == 200
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_fidele")
    compte = compte_de(db, cle)
    compte.terms_accepted_at = beta_service.now_utc() - timedelta(days=200)
    compte.feedback_due_at = None
    db.commit()
    resilier(client, stripe, "sub_fidele", identifiant, client_stripe)
    assert compte_de(db, cle).status == "pending_payment"

    assert beta_service.tick(db)["released_unpaid"] == 0
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is not None


def test_webhook_stripe_arrete_la_lecture_d_un_corps_sans_longueur_annoncee(stripe):
    import asyncio

    from app.main import app
    from app.routes import billing

    morceau = b"x" * (64 * 1024)
    lus = 0
    reponse = {}

    async def recevoir():
        nonlocal lus
        if lus >= 640:
            return {"type": "http.request", "body": b"", "more_body": False}
        lus += 1
        return {"type": "http.request", "body": morceau, "more_body": True}

    async def envoyer(message):
        if message["type"] == "http.response.start":
            reponse["status"] = message["status"]

    portee = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http",
        "path": "/billing/webhook", "raw_path": b"/billing/webhook", "query_string": b"", "root_path": "",
        "headers": [(b"content-type", b"text/plain"), (b"transfer-encoding", b"chunked")],
        "client": ("203.0.113.9", 4242), "server": ("testserver", 80),
    }
    asyncio.run(app(portee, recevoir, envoyer))
    assert reponse["status"] == 413
    assert lus * len(morceau) <= billing.MAX_WEBHOOK_BYTES + len(morceau)


def test_place_du_pack_seulement_apres_un_paiement(client, db, lance, stripe):
    from app.services import pack_service
    from tests.outils_paiement import envoyer_evenement

    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_essai", offre="pack", statut="trialing")
    assert compte_de(db, cle).founder_number is None
    changer_statut(client, stripe, "sub_essai", identifiant, client_stripe, "active")
    apres_essai = compte_de(db, cle)
    assert (apres_essai.founder_number, apres_essai.plan) == (None, "pro")
    changer_statut(client, stripe, "sub_essai", identifiant, client_stripe, "past_due")
    assert compte_de(db, cle).founder_number is None
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL

    stripe.abonnements["sub_essai"]["status"] = "active"
    stripe.facture_payee("sub_essai", intention="pi_essai")
    reponse = envoyer_evenement(client, "invoice.paid", {"id": "in_1", "customer": client_stripe, "subscription": "sub_essai"})
    assert reponse.json() == {"status": "updated"}
    payee = compte_de(db, cle)
    assert (payee.founder_number, payee.plan, payee.status) == (1, "pack", "active")


def test_facture_a_zero_n_attribue_pas_de_place(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_zero", offre="pack", statut="trialing")
    stripe.facture_payee("sub_zero", montant=0)
    changer_statut(client, stripe, "sub_zero", identifiant, client_stripe, "active")
    assert compte_de(db, cle).founder_number is None


def test_abonnement_a_un_prix_inconnu_n_ouvre_pas_le_compte(client, db, lance, stripe):
    from tests.outils_paiement import envoyer_evenement

    cle = inscrire_sans_code(client)
    assert compte_de(db, cle).status == "pending_payment"
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    compte = compte_de(db, cle)
    stripe.abonnement("sub_autre", compte.stripe_customer_id, "price_autre_produit_a_1_euro", statut="active")
    objet = {"id": "sub_autre", "customer": compte.stripe_customer_id, "metadata": {}}
    assert envoyer_evenement(client, "customer.subscription.created", objet).status_code == 200
    compte = compte_de(db, cle)
    assert (compte.status, compte.plan) == ("pending_payment", "pro")


def test_pack_bascule_vers_un_prix_inconnu_perd_le_pack(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_pack", offre="pack")
    assert compte_de(db, cle).founder_number == 1
    stripe.abonnements["sub_pack"]["items"]["data"][0]["price"]["id"] = "price_ancien_moins_cher"
    changer_statut(client, stripe, "sub_pack", identifiant, client_stripe, "active")
    compte = compte_de(db, cle)
    assert (compte.founder_number, compte.plan, compte.status) == (None, "pro", "pending_payment")
