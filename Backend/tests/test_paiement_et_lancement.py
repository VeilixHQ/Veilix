import time
from datetime import timedelta, timezone

import httpx
import pytest
from fastapi import HTTPException

from app.core import config
from app.core.keys import stored_key_id
from app.models.key import Key
from app.services import beta_service, billing_service, pack_service
from tests.conftest import code_d_acces, corps_d_inscription, entetes, nouvelle_cle
from tests.outils_paiement import PRIX, envoyer_evenement


@pytest.fixture
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))
    monkeypatch.setattr(config, "LAUNCH_NOTIFY_ENABLED", True)
    return monkeypatch


def inscrire_sans_code(client, contact="nouveau@example.com"):
    cle = nouvelle_cle()
    corps = {"key_id": cle, "contact_email": contact, "accept_terms": True}
    return cle, client.post("/key/register", json=corps)


def cle_en_base(db, cle):
    db.expire_all()
    return db.query(Key).filter(Key.key_id == stored_key_id(cle)).one()


def test_inscription_sans_code_fermee_avant_le_lancement(client, monkeypatch, stripe):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=1))
    assert client.get("/beta/status").json()["signup_open"] is False
    assert inscrire_sans_code(client)[1].status_code == 403


def test_inscription_sans_code_fermee_tant_que_le_paiement_n_est_pas_configure(client, lance):
    assert billing_service.configured() is False
    assert client.get("/beta/status").json()["signup_open"] is False
    assert inscrire_sans_code(client)[1].status_code == 403
    assert client.post("/billing/checkout", headers=entetes(nouvelle_cle()), json={"plan": "pro"}).status_code == 401


def test_parcours_complet_apres_le_lancement(client, db, lance, stripe):
    assert client.get("/beta/status").json()["signup_open"] is True
    cle, reponse = inscrire_sans_code(client)
    assert reponse.status_code == 200
    assert reponse.json()["status"] == "pending_payment" and reponse.json()["plan"] == "pro"
    assert client.get("/key/me", headers=entetes(cle)).status_code == 402
    assert client.post("/alias", headers=entetes(cle), json={"destination_email": "a@example.com"}).status_code == 402
    assert client.get("/billing/status", headers=entetes(cle)).json() == {"open": True, "subscription_status": None, "period_end": None, "can_manage": False, "publishable_key": "pk_test_veilix"}

    session = client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})
    assert session.json() == {"client_secret": "cs_1_secret_test", "publishable_key": "pk_test_veilix"}
    envoye = stripe.derniere_session()
    cle_db = cle_en_base(db, cle)
    assert envoye["line_items[0][price]"] == PRIX["pro_mensuel"]
    assert envoye["subscription_data[trial_period_days]"] == "14"
    assert envoye["client_reference_id"] == str(cle_db.id)
    assert envoye["customer"] == cle_db.stripe_customer_id == "cus_1"
    assert envoye["payment_method_collection"] == "always"

    stripe.abonnement("sub_1", "cus_1", PRIX["pro_mensuel"])
    assert envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(cle_db.id), "customer": "cus_1", "subscription": "sub_1"}).json() == {"status": "updated"}
    compte = client.get("/key/me", headers=entetes(cle))
    assert compte.status_code == 200 and compte.json()["plan"] == "pro"
    assert cle_en_base(db, cle).subscription_status == "trialing"
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 409
    assert client.post("/billing/portal", headers=entetes(cle)).json() == {"url": "https://billing.stripe.test/p/1"}

    stripe.abonnements["sub_1"]["status"] = "past_due"
    envoyer_evenement(client, "customer.subscription.updated", {"id": "sub_1", "customer": "cus_1", "metadata": {"veilix_key": str(cle_db.id)}})
    assert client.get("/key/me", headers=entetes(cle)).status_code == 200

    stripe.abonnements["sub_1"]["status"] = "canceled"
    envoyer_evenement(client, "customer.subscription.deleted", {"id": "sub_1", "customer": "cus_1", "metadata": {}})
    assert cle_en_base(db, cle).status == "pending_payment"
    assert client.get("/key/me", headers=entetes(cle)).status_code == 402
    nouvelle_session = client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "yearly"})
    assert nouvelle_session.status_code == 200
    assert "subscription_data[trial_period_days]" not in stripe.derniere_session()
    assert stripe.clients == 1


def test_le_paiement_ne_reactive_pas_une_cle_suspendue(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    cle_db = cle_en_base(db, cle)
    cle_db.status = "suspended"
    cle_db.suspension_reason = "fraud"
    db.commit()
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 403
    stripe.abonnement("sub_9", "cus_9", PRIX["pro_annuel"], statut="active")
    envoyer_evenement(client, "customer.subscription.created", {"id": "sub_9", "customer": "cus_9", "metadata": {"veilix_key": str(cle_db.id)}})
    assert cle_en_base(db, cle).status == "suspended"


def test_pack_attribue_au_paiement_et_refuse_s_il_est_epuise(client, db, lance, stripe, monkeypatch):
    cle, _ = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack", "interval": "monthly"}).status_code == 200
    assert stripe.derniere_session()["line_items[0][price]"] == PRIX["pack"]
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_2", "cus_1", PRIX["pack"], statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": "sub_2"})
    payee = cle_en_base(db, cle)
    assert payee.plan == "pack" and payee.founder_number == 1 and payee.status == "active"

    autre, _ = inscrire_sans_code(client, contact="autre@example.com")
    monkeypatch.setattr(pack_service, "availability", lambda db: {"total": 100, "taken": 100, "remaining": 0})
    assert client.post("/billing/checkout", headers=entetes(autre), json={"plan": "pack"}).status_code == 409


def test_webhook_refuse_les_signatures_fausses_ou_anciennes(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_3", "cus_3", PRIX["pro_annuel"], statut="active")
    objet = {"client_reference_id": str(identifiant), "customer": "cus_3", "subscription": "sub_3"}
    assert envoyer_evenement(client, "checkout.session.completed", objet, secret="whsec_faux").status_code == 400
    assert envoyer_evenement(client, "checkout.session.completed", objet, horodatage=1).status_code == 400
    corps = b'{"type": "checkout.session.completed"}'
    assert client.post("/billing/webhook", content=corps).status_code == 400
    assert client.post("/billing/webhook", content=corps, headers={"Stripe-Signature": "t=abc,v1=00"}).status_code == 400
    assert cle_en_base(db, cle).status == "pending_payment"
    assert not [appel for appel in stripe.appels if appel[1].startswith("subscriptions/")]


def test_webhook_ignore_un_client_qui_ne_correspond_pas(client, db, lance, stripe):
    victime, _ = inscrire_sans_code(client, contact="victime@example.com")
    client.post("/billing/checkout", headers=entetes(victime), json={"plan": "pro"})
    identifiant = cle_en_base(db, victime).id
    stripe.abonnement("sub_4", "cus_autre", PRIX["pro_annuel"], statut="active")
    reponse = envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_autre", "subscription": "sub_4"})
    assert reponse.json() == {"status": "ignored"}
    assert cle_en_base(db, victime).status == "pending_payment"


def test_beta_testeurs_invites_a_enregistrer_leur_carte_au_lancement(client, db, emails, monkeypatch, stripe):
    lancement = beta_service.now_utc() + timedelta(days=1)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    testeur = cle_en_base(db, cle)
    assert testeur.plan == "pack" and testeur.status == "active"

    assert billing_service.require_payment_after_launch(db, lancement - timedelta(minutes=1)) == 0
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    fin_offerte = int((lancement + timedelta(days=90)).replace(tzinfo=timezone.utc).timestamp())
    assert stripe.derniere_session()["subscription_data[trial_end]"] == str(fin_offerte)

    emails.clear()
    assert beta_service.tick(db, lancement + timedelta(minutes=1))["payment_requested"] == 1
    assert cle_en_base(db, cle).status == "pending_payment"
    assert emails[-1]["subject"] == "Veilix est lancé : ajoutez votre carte pour garder votre accès"
    assert "90 jours offerts" in emails[-1]["text"]
    assert billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=2)) == 0

    stripe.abonnement("sub_5", "cus_1", PRIX["pack"], fin=fin_offerte)
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(testeur.id), "customer": "cus_1", "subscription": "sub_5"})
    payeur = cle_en_base(db, cle)
    assert payeur.status == "active" and payeur.plan == "pack" and payeur.founder_number == testeur.founder_number


def test_beta_testeurs_gardent_l_acces_si_le_paiement_n_est_pas_pret(client, db, monkeypatch):
    lancement = beta_service.now_utc() - timedelta(minutes=1)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private")))
    assert billing_service.require_payment_after_launch(db, beta_service.now_utc()) == 0
    assert cle_en_base(db, cle).status == "active"


def test_suivi_de_l_abonnement_pour_une_cle_en_attente(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    assert client.post("/billing/portal", headers=entetes(cle)).status_code == 404
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    etat = client.get("/billing/status", headers=entetes(cle)).json()
    assert etat["can_manage"] is True and etat["subscription_status"] is None


def test_inscription_abandonnee_avant_paiement_purgee_apres_une_semaine(client, db, lance, stripe):
    cle, reponse = inscrire_sans_code(client)
    assert reponse.status_code == 200
    maintenant = beta_service.now_utc()
    assert beta_service.release_abandoned_signups(db, maintenant) == 0
    assert beta_service.release_abandoned_signups(db, maintenant + timedelta(days=8)) == 1
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


def test_abonne_et_testeur_jamais_purges(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    cle_en_base(db, cle).stripe_subscription_id = "sub_test"
    db.commit()
    testeur = nouvelle_cle()
    client.post("/key/register", json=corps_d_inscription(testeur, code_d_acces("private"), "testeur@example.com"))
    db.query(Key).update({Key.status: "pending_payment"})
    db.commit()
    assert beta_service.release_abandoned_signups(db, beta_service.now_utc() + timedelta(days=30)) == 0


def test_offre_plus_refusee(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    assert "plus_available" not in client.get("/pack/availability").json()
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "plus"}).status_code == 422


@pytest.mark.parametrize("signature", ["t=²²²²²²²²²²,v1=00", "t={maintenant},v1=éé", "t={maintenant},v1=00,v1=²"])
def test_webhook_refuse_une_signature_non_ascii_sans_erreur_interne(stripe, signature):
    entete = signature.format(maintenant=int(time.time()))
    with pytest.raises(HTTPException) as refus:
        billing_service.verify_event(b'{"type": "checkout.session.completed"}', entete)
    assert refus.value.status_code == 400


def test_le_pack_se_paie_des_l_abonnement_et_reserve_son_numero(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"}).status_code == 200
    envoye = stripe.derniere_session()
    assert envoye["line_items[0][price]"] == PRIX["pack"]
    assert not [champ for champ in envoye if "trial" in champ]

    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_pack", "cus_1", PRIX["pack"], statut="active")
    stripe.facture_payee("sub_pack")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": "sub_pack"})
    payeur = cle_en_base(db, cle)
    assert payeur.status == "active" and payeur.plan == "pack" and payeur.founder_number == 1
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL - 1


@pytest.mark.parametrize("intervalle", ["monthly", "yearly"])
def test_le_plan_pro_garde_son_essai(client, lance, stripe, intervalle):
    cle, _ = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": intervalle})
    assert stripe.derniere_session()["subscription_data[trial_period_days]"] == "14"


def test_essai_du_pack_sans_paiement_ne_reserve_aucun_numero(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_7", "cus_1", PRIX["pack"], statut="trialing")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": "sub_7"})
    en_essai = cle_en_base(db, cle)
    assert en_essai.status == "active" and en_essai.plan == "pro" and en_essai.founder_number is None
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL

    stripe.abonnements["sub_7"]["status"] = "canceled"
    envoyer_evenement(client, "customer.subscription.deleted", {"id": "sub_7", "customer": "cus_1", "metadata": {}})
    assert cle_en_base(db, cle).founder_number is None
    assert pack_service.availability(db)["remaining"] == pack_service.PACK_TOTAL


def test_numero_du_pack_attribue_au_premier_paiement_apres_l_essai(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_8", "cus_1", PRIX["pack"], statut="trialing")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": "sub_8"})
    stripe.abonnements["sub_8"]["status"] = "active"
    envoyer_evenement(client, "customer.subscription.updated", {"id": "sub_8", "customer": "cus_1", "metadata": {"veilix_key": str(identifiant)}})
    assert cle_en_base(db, cle).founder_number is None
    stripe.facture_payee("sub_8")
    envoyer_evenement(client, "invoice.paid", {"id": "in_1", "customer": "cus_1", "subscription": "sub_8"})
    assert cle_en_base(db, cle).founder_number == 1
    stripe.abonnements["sub_8"]["status"] = "past_due"
    envoyer_evenement(client, "customer.subscription.updated", {"id": "sub_8", "customer": "cus_1", "metadata": {"veilix_key": str(identifiant)}})
    en_retard = cle_en_base(db, cle)
    assert en_retard.founder_number == 1 and en_retard.plan == "pack"


def remplir_le_pack(db):
    for numero in range(1, pack_service.PACK_TOTAL + 1):
        db.add(Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero))
    db.commit()


def test_pack_jamais_accorde_sans_numero(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement("sub_9", "cus_1", PRIX["pack"], statut="trialing")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": "sub_9"})
    assert cle_en_base(db, cle).plan == "pro"

    remplir_le_pack(db)
    stripe.abonnements["sub_9"]["status"] = "past_due"
    envoyer_evenement(client, "customer.subscription.updated", {"id": "sub_9", "customer": "cus_1", "metadata": {"veilix_key": str(identifiant)}})
    en_retard = cle_en_base(db, cle)
    assert en_retard.plan == "pro" and en_retard.founder_number is None

    stripe.abonnements["sub_9"]["status"] = "active"
    envoyer_evenement(client, "customer.subscription.updated", {"id": "sub_9", "customer": "cus_1", "metadata": {"veilix_key": str(identifiant)}})
    payee = cle_en_base(db, cle)
    assert payee.plan == "pro" and payee.founder_number is None


def test_paiement_du_pack_refuse_quand_il_ne_reste_aucun_numero(client, db, lance, stripe):
    remplir_le_pack(db)
    cle, _ = inscrire_sans_code(client)
    reponse = client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    assert reponse.status_code == 409
    assert not [appel for appel in stripe.appels if appel[1] == "checkout/sessions"]


def abonne_actif(client, db, stripe, abonnement="sub_6"):
    cle, _ = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    identifiant = cle_en_base(db, cle).id
    stripe.abonnement(abonnement, "cus_1", PRIX["pro_annuel"], statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(identifiant), "customer": "cus_1", "subscription": abonnement})
    assert cle_en_base(db, cle).subscription_status == "active"
    return cle


def test_suppression_du_compte_resilie_l_abonnement(client, db, lance, stripe):
    cle = abonne_actif(client, db, stripe)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert ("DELETE", "subscriptions/sub_6", {}) in stripe.appels
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


def test_suppression_du_compte_refusee_si_stripe_ne_resilie_pas(client, db, lance, stripe, monkeypatch):
    cle = abonne_actif(client, db, stripe)
    repondre = stripe.request

    def resiliation_en_panne(method, url, **options):
        if method == "DELETE":
            return httpx.Response(500, json={"error": {"message": "panne"}})
        return repondre(method, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", resiliation_en_panne)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 502
    assert cle_en_base(db, cle).status == "active"


def test_suppression_du_compte_si_stripe_ne_connait_pas_l_abonnement(client, db, lance, stripe):
    cle = abonne_actif(client, db, stripe)
    del stripe.abonnements["sub_6"]
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert not [appel for appel in stripe.appels if appel[0] == "DELETE"]
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


def test_suppression_du_compte_si_l_abonnement_disparait_pendant_la_resiliation(client, db, lance, stripe, monkeypatch):
    cle = abonne_actif(client, db, stripe)
    repondre = stripe.request

    def abonnement_disparu(method, url, **options):
        if method == "DELETE":
            return httpx.Response(400, json={"error": {"code": "resource_missing", "message": "No such subscription"}})
        return repondre(method, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", abonnement_disparu)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


@pytest.mark.parametrize("panne", [httpx.ConnectError("injoignable"), httpx.Response(503, json={})])
def test_suppression_du_compte_refusee_si_stripe_est_en_panne(client, db, lance, stripe, monkeypatch, panne):
    cle = abonne_actif(client, db, stripe)

    def stripe_en_panne(method, url, **options):
        if isinstance(panne, Exception):
            raise panne
        return panne

    monkeypatch.setattr(billing_service._CLIENT, "request", stripe_en_panne)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 502
    assert cle_en_base(db, cle).status == "active"


def test_suppression_sans_stripe_configure_ni_abonnement(client, db, monkeypatch):
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    monkeypatch.setattr(billing_service._CLIENT, "request", lambda *args, **options: pytest.fail("Stripe ne doit pas être appelé"))
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("public"))).status_code == 200
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    db.expire_all()
    assert db.query(Key).filter(Key.key_id == stored_key_id(cle)).first() is None


def test_suppression_sans_appel_si_l_abonnement_est_deja_termine(client, db, lance, stripe):
    cle = abonne_actif(client, db, stripe)
    stripe.abonnements["sub_6"]["status"] = "canceled"
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert not [appel for appel in stripe.appels if appel[0] == "DELETE"]


def test_compte_non_paye_conserve_si_la_resiliation_echoue(client, db, stripe, monkeypatch):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("public"))).status_code == 200
    compte = cle_en_base(db, cle)
    compte.status = "pending_payment"
    compte.stripe_subscription_id = "sub_impaye"
    db.commit()
    stripe.abonnement("sub_impaye", "cus_1", PRIX["pro_mensuel"], statut="incomplete")
    monkeypatch.setattr(billing_service._CLIENT, "request", lambda method, url, **options: httpx.Response(503, json={}))
    plus_tard = beta_service.now_utc() + timedelta(days=30)
    assert beta_service.release_unpaid(db, plus_tard) == 0
    assert cle_en_base(db, cle).stripe_subscription_id == "sub_impaye"

    monkeypatch.setattr(billing_service._CLIENT, "request", stripe.request)
    assert beta_service.release_unpaid(db, plus_tard) == 1
    assert ("DELETE", "subscriptions/sub_impaye", {}) in stripe.appels


def test_caisse_integree_parametres(client, db, lance, stripe):
    cle, _ = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"}).status_code == 200
    envoye = stripe.derniere_session()
    assert envoye["ui_mode"] == "elements"
    assert envoye["return_url"] == f"{config.FRONTEND_URL}/paiement/retour?session_id={{CHECKOUT_SESSION_ID}}"
    assert "success_url" not in envoye and "cancel_url" not in envoye
    assert not any(nom.startswith("payment_method_types") for nom in envoye)


def test_paiement_ferme_sans_cle_publiable(client, lance, stripe):
    lance.setattr(config, "STRIPE_PUBLISHABLE_KEY", "")
    assert billing_service.configured() is False
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces())).status_code == 200
    assert client.get("/billing/status", headers=entetes(cle)).json()["open"] is False
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"}).status_code == 503


def test_une_demande_de_carte_qui_n_est_pas_partie_est_renvoyee(client, db, stripe, emails, monkeypatch):
    lancement = beta_service.now_utc() - timedelta(minutes=1)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200
    envoi = billing_service.email_service.send_payment_required

    def panne(*_, **__):
        raise RuntimeError("messagerie indisponible")

    monkeypatch.setattr(billing_service.email_service, "send_payment_required", panne)
    assert billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=2)) == 1
    assert cle_en_base(db, cle).status == "pending_payment"
    assert cle_en_base(db, cle).payment_requested_at is None
    monkeypatch.setattr(billing_service.email_service, "send_payment_required", envoi)
    emails.clear()
    billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=12))
    billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=22))
    assert [e["subject"] for e in emails].count("Veilix est lancé : ajoutez votre carte pour garder votre accès") == 1
    assert cle_en_base(db, cle).payment_requested_at == lancement + timedelta(minutes=12)


def test_la_demande_de_carte_ne_retient_pas_la_place_sans_fin(client, db, stripe, emails, monkeypatch):
    lancement = beta_service.now_utc() - timedelta(days=60)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"))).status_code == 200

    def panne(*_, **__):
        raise RuntimeError("adresse refusée")

    monkeypatch.setattr(billing_service.email_service, "send_payment_required", panne)
    billing_service.require_payment_after_launch(db, lancement + timedelta(minutes=2))
    assert cle_en_base(db, cle).payment_requested_at is None
    billing_service.require_payment_after_launch(db, lancement + timedelta(days=8))
    assert cle_en_base(db, cle).payment_requested_at == lancement + timedelta(days=8)
