import threading
import time
from datetime import timedelta, timezone

import pytest

from app.core import config
from app.core.keys import stored_key_id
from app.models.key import Key
from app.services import beta_service, billing_service, billing_watch_service, email_service, pack_service
from tests.conftest import code_d_acces, corps_d_inscription, entetes, nouvelle_cle
from tests.outils_paiement import PRIX, abonner, changer_statut, compte_de, envoyer_evenement, inscrire_sans_code, resilier

DECLARATION = {"name": "Camille Martin", "email": "camille@example.com"}
ANCIEN = "price_ancien"


@pytest.fixture
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


@pytest.fixture
def avant_lancement(monkeypatch):
    lancement = beta_service.now_utc() + timedelta(days=10)
    monkeypatch.setattr(config, "LAUNCH_AT", lancement)
    return lancement


@pytest.fixture
def testeur(client, db, stripe, emails, avant_lancement):
    cle = nouvelle_cle()
    assert client.post("/key/register", json=corps_d_inscription(cle, code_d_acces("private"), "testeur@example.com")).status_code == 200
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pack", 1)
    return cle


def sujets(emails, destinataire):
    return [message["subject"] for message in emails if message["to"] == destinataire]


def changer_de_prix(client, db, stripe, cle, prix, statut="active"):
    compte = compte_de(db, cle)
    stripe.abonnements[compte.stripe_subscription_id]["items"]["data"][0]["price"]["id"] = prix
    return changer_statut(client, stripe, compte.stripe_subscription_id, compte.id, compte.stripe_customer_id, statut)


@pytest.mark.parametrize("cle_secrete, reel, attendu", [
    ("sk_test_veilix", True, "ignored"),
    ("sk_test_veilix", False, "updated"),
    ("rk_live_veilix", False, "ignored"),
    ("rk_live_veilix", True, "updated"),
])
def test_seuls_les_evenements_du_bon_mode_sont_traites(client, db, stripe, lance, emails, monkeypatch, cle_secrete, reel, attendu):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", cle_secrete)
    compte = compte_de(db, cle)
    stripe.abonnements["sub_1"]["status"] = "canceled"
    objet = {"id": "sub_1", "customer": compte.stripe_customer_id, "metadata": {"veilix_key": str(compte.id)}}
    assert envoyer_evenement(client, "customer.subscription.deleted", objet, livemode=reel).json() == {"status": attendu}
    assert compte_de(db, cle).subscription_status == ("active" if attendu == "ignored" else "canceled")


def test_un_evenement_du_mauvais_mode_previent_le_support_une_fois(client, db, stripe, lance, emails, monkeypatch):
    envoyer = email_service.send_wrong_mode_to_support

    def panne(*_):
        raise OSError("envoi impossible")

    monkeypatch.setattr(email_service, "send_wrong_mode_to_support", panne)
    assert envoyer_evenement(client, "invoice.paid", {"id": "in_1"}, livemode=True).json() == {"status": "ignored"}
    assert emails == []
    monkeypatch.setattr(email_service, "send_wrong_mode_to_support", envoyer)
    for _ in range(2):
        assert envoyer_evenement(client, "invoice.paid", {"id": "in_1"}, livemode=True).json() == {"status": "ignored"}
    [alerte] = emails
    assert (alerte["to"], alerte["subject"]) == (email_service.SUPPORT_EMAIL, "Message Stripe du mauvais mode")
    assert "invoice.paid" in alerte["text"]


@pytest.mark.parametrize("offre, reglage, numero", [("pack", "STRIPE_PRICE_PACK_YEARLY", 1), ("pro", "STRIPE_PRICE_PRO_MONTHLY", None)])
def test_un_ancien_prix_declare_garde_l_offre(client, db, stripe, lance, emails, monkeypatch, offre, reglage, numero):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre=offre)
    monkeypatch.setattr(config, "STRIPE_FORMER_PRICES", {**config.STRIPE_FORMER_PRICES, reglage: frozenset({ANCIEN})})
    emails.clear()
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number, compte.status) == (offre, numero, "active")
    assert billing_service.billed_offer_of(stripe.abonnements["sub_1"]) == ("pack" if offre == "pack" else "pro-mensuel")
    assert emails == []


def test_une_facture_a_un_ancien_prix_du_pack_donne_la_place(client, db, stripe, lance, monkeypatch):
    monkeypatch.setattr(config, "STRIPE_FORMER_PRICES", {**config.STRIPE_FORMER_PRICES, "STRIPE_PRICE_PACK_YEARLY": frozenset({ANCIEN})})
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    compte = compte_de(db, cle)
    stripe.abonnement("sub_1", compte.stripe_customer_id, ANCIEN, statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pack", 1)


def test_les_anciens_prix_se_lisent_dans_la_configuration():
    assert config.price_list(" price_a , ,price_b,") == frozenset({"price_a", "price_b"})
    assert set(config.STRIPE_FORMER_PRICES) == {"STRIPE_PRICE_PRO_MONTHLY", "STRIPE_PRICE_PRO_YEARLY", "STRIPE_PRICE_PACK_YEARLY"}


def test_un_prix_non_declare_garde_l_acces_et_previent_le_support_une_fois(client, db, stripe, lance, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    emails.clear()
    for _ in range(2):
        assert changer_de_prix(client, db, stripe, cle, ANCIEN).json() == {"status": "updated"}
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number, compte.status) == ("pack", 1, "active")
    [alerte] = [message for message in emails if message["to"] == email_service.SUPPORT_EMAIL]
    assert "sub_1" in alerte["text"] and ANCIEN in alerte["text"]


def test_un_abonnement_termine_a_un_prix_non_declare_ferme_bien_l_acces(client, db, stripe, lance, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    changer_de_prix(client, db, stripe, cle, ANCIEN, statut="canceled")
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number, compte.status) == ("pro", None, "pending_payment")


def test_une_alerte_de_prix_non_envoyee_est_reprise_a_l_evenement_suivant(client, db, stripe, lance, emails, monkeypatch):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    emails.clear()
    envoyer = email_service.send_unknown_price_to_support

    def panne(*_):
        raise OSError("envoi impossible")

    monkeypatch.setattr(email_service, "send_unknown_price_to_support", panne)
    assert changer_de_prix(client, db, stripe, cle, ANCIEN).status_code == 200
    assert compte_de(db, cle).status == "active" and emails == []
    monkeypatch.setattr(email_service, "send_unknown_price_to_support", envoyer)
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    [alerte] = emails
    assert "STRIPE_PRICE_PACK_YEARLY_FORMER" in alerte["text"]


def test_un_paiement_a_un_prix_ajoute_ensuite_ouvre_le_compte(client, db, stripe, lance, emails, monkeypatch):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    compte = compte_de(db, cle)
    session = terminer_session(stripe, "sub_1")
    stripe.abonnement("sub_1", compte.stripe_customer_id, ANCIEN, statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    assert compte_de(db, cle).status == "pending_payment"
    etat = lire_session(client, cle, session)
    assert (etat["access"], etat["closed"]) == (False, None)
    monkeypatch.setattr(config, "STRIPE_FORMER_PRICES", {**config.STRIPE_FORMER_PRICES, "STRIPE_PRICE_PRO_MONTHLY": frozenset({ANCIEN})})
    assert billing_watch_service.reconcile(db, beta_service.now_utc()) == 1
    assert (compte_de(db, cle).status, compte_de(db, cle).plan) == ("active", "pro")
    assert lire_session(client, cle, session)["access"] is True


@pytest.mark.parametrize("offre, numero", [("pro", None), ("pack", 1)])
def test_un_impaye_regle_a_un_prix_non_declare_rouvre_le_compte(client, db, stripe, lance, emails, offre, numero):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre=offre)
    changer_de_prix(client, db, stripe, cle, ANCIEN, statut="unpaid")
    assert (compte_de(db, cle).status, compte_de(db, cle).founder_number) == ("pending_payment", None)
    emails.clear()
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number, compte.status) == (offre, numero, "active")
    assert sujets(emails, email_service.SUPPORT_EMAIL) == ["Prix Stripe à reconnaître"]


def test_la_relecture_reguliere_rouvre_aussi_un_impaye_regle(client, db, stripe, lance, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    compte = compte_de(db, cle)
    compte.status = "pending_payment"
    db.commit()
    assert billing_watch_service.reconcile(db, beta_service.now_utc()) == 1
    assert compte_de(db, cle).status == "active"


def test_un_pack_regle_apres_epuisement_est_rembourse(client, db, stripe, lance, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    changer_de_prix(client, db, stripe, cle, ANCIEN, statut="unpaid")
    db.add_all([Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero) for numero in range(1, pack_service.PACK_TOTAL + 1)])
    db.commit()
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number, compte.status, compte.subscription_status) == ("pro", None, "pending_payment", "canceled")
    assert stripe.abonnements["sub_1"]["status"] == "canceled" and len(stripe.remboursements) == 1


@pytest.mark.parametrize("cas", ["annulee", "remboursee"])
def test_un_pack_non_regle_a_un_prix_non_declare_reste_ferme(client, db, stripe, lance, emails, cas):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    changer_de_prix(client, db, stripe, cle, ANCIEN, statut="unpaid")
    if cas == "annulee":
        stripe.factures["in_auto_sub_1"].update(status="void", amount_paid=0)
    else:
        stripe.remboursements.append({"id": "re_support", "status": "succeeded", "payment_intent": "pi_auto_sub_1", "created": int(time.time())})
    emails.clear()
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    compte = compte_de(db, cle)
    assert (compte.founder_number, compte.status) == (None, "pending_payment")
    assert sujets(emails, email_service.SUPPORT_EMAIL) == ["Prix Stripe à reconnaître"]


def test_un_compte_suspendu_reste_suspendu_a_un_prix_non_declare(client, db, stripe, lance, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    compte = compte_de(db, cle)
    compte.status = "suspended"
    db.commit()
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    assert compte_de(db, cle).status == "suspended"


@pytest.mark.parametrize("declare, attendu", [(True, ANCIEN), (False, PRIX["pack"])])
def test_garder_le_pack_avant_l_echeance_garde_aussi_son_prix(client, db, stripe, lance, emails, monkeypatch, declare, attendu):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    anciens = {**config.STRIPE_FORMER_PRICES, "STRIPE_PRICE_PACK_YEARLY": frozenset({ANCIEN})}
    monkeypatch.setattr(config, "STRIPE_FORMER_PRICES", anciens)
    changer_de_prix(client, db, stripe, cle, ANCIEN)
    assert client.post("/billing/changement", headers=entetes(cle), json={"target": "pro-annuel", "amount": 0}).json()["status"] == "done"
    if not declare:
        monkeypatch.setattr(config, "STRIPE_FORMER_PRICES", {**anciens, "STRIPE_PRICE_PACK_YEARLY": frozenset()})
    assert client.post("/billing/changement", headers=entetes(cle), json={"target": "pack", "amount": 0}).json()["status"] == "done"
    assert stripe.abonnements["sub_1"]["items"]["data"][0]["price"]["id"] == attendu
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pack", 1)


def test_un_testeur_garde_son_acces_gratuit_si_son_abonnement_s_arrete_avant_le_lancement(client, db, stripe, testeur):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", offre="pack", statut="trialing")
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    compte = compte_de(db, testeur)
    assert (compte.status, compte.plan, compte.founder_number, compte.subscription_status) == ("active", "pack", 1, "canceled")


def test_un_testeur_passe_au_pro_retrouve_son_pack_offert(client, db, stripe, testeur):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", statut="trialing")
    assert compte_de(db, testeur).plan == "pro"
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    compte = compte_de(db, testeur)
    assert (compte.status, compte.plan, compte.founder_number) == ("active", "pack", 1)


def test_un_testeur_a_qui_le_pack_est_refuse_garde_son_acces_gratuit(client, db, stripe, testeur):
    compte = compte_de(db, testeur)
    compte.plan, compte.founder_number = "pro", None
    db.commit()
    assert client.post("/billing/checkout", headers=entetes(testeur), json={"plan": "pack"}).status_code == 200
    db.add_all([Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero) for numero in range(1, pack_service.PACK_TOTAL + 1)])
    db.commit()
    compte = compte_de(db, testeur)
    stripe.abonnement("sub_1", compte.stripe_customer_id, PRIX["pack"], statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    compte = compte_de(db, testeur)
    assert stripe.abonnements["sub_1"]["status"] == "canceled" and stripe.remboursements
    assert (compte.status, compte.plan, compte.founder_number, compte.subscription_status) == ("active", "pro", None, "canceled")


def test_un_testeur_suspendu_reste_suspendu(client, db, stripe, testeur):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", offre="pack", statut="trialing")
    compte = compte_de(db, testeur)
    compte.status, compte.suspension_reason = "suspended", "fraud"
    db.commit()
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    assert (compte_de(db, testeur).status, compte_de(db, testeur).founder_number) == ("suspended", 1)


def test_apres_le_lancement_un_testeur_qui_arrete_rend_sa_place(client, db, stripe, testeur, monkeypatch):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", offre="pack", statut="trialing")
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    compte = compte_de(db, testeur)
    assert (compte.status, compte.plan, compte.founder_number) == ("pending_payment", "pro", None)


def test_les_jours_offerts_annonces_au_lancement_restent_acquis(client, db, stripe, emails, testeur, avant_lancement):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", offre="pack", statut="trialing")
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    stripe.abonnements["sub_1"]["ended_at"] = int(time.time())
    client.post("/billing/checkout", headers=entetes(testeur), json={"plan": "pack"})
    fin = int((avant_lancement + timedelta(days=config.BETA_TESTER_FREE_DAYS)).replace(tzinfo=timezone.utc).timestamp())
    assert stripe.derniere_session()["subscription_data[trial_end]"] == str(fin)
    assert billing_service.require_payment_after_launch(db, avant_lancement + timedelta(minutes=1)) == 1
    assert compte_de(db, testeur).status == "pending_payment"


def test_les_jours_offerts_ne_se_reprennent_pas_apres_le_lancement(client, db, stripe, testeur, monkeypatch):
    identifiant, client_stripe = abonner(client, db, stripe, testeur, "sub_1", offre="pack", statut="trialing")
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(days=5))
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    stripe.abonnements["sub_1"]["ended_at"] = int(time.time())
    client.post("/billing/checkout", headers=entetes(testeur), json={"plan": "pack"})
    assert "subscription_data[trial_end]" not in stripe.derniere_session()


@pytest.fixture
def ancien_du_pack(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    client.post("/billing/changement", headers=entetes(cle), json={"target": "pro-annuel", "amount": 0})
    stripe.renouveler("sub_1")
    changer_statut(client, stripe, "sub_1", compte_de(db, cle).id, compte_de(db, cle).stripe_customer_id, "active")
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pro", 1)
    return cle


@pytest.mark.parametrize("statut", ["active", "past_due"])
def test_reprendre_le_pack_attend_le_paiement_du_pack(client, db, stripe, ancien_du_pack, statut):
    changer_de_prix(client, db, stripe, ancien_du_pack, PRIX["pack"], statut=statut)
    compte = compte_de(db, ancien_du_pack)
    assert (compte.plan, compte.founder_number, compte.status) == ("pro", 1, "active")
    stripe.facture_payee("sub_1", montant=1300, intention="pi_pack", prix=PRIX["pack"])
    changer_statut(client, stripe, "sub_1", compte.id, compte.stripe_customer_id, "active")
    assert (compte_de(db, ancien_du_pack).plan, compte_de(db, ancien_du_pack).founder_number) == ("pack", 1)


def test_un_pack_en_retard_de_paiement_garde_ses_avantages_pendant_le_delai(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_1", offre="pack")
    stripe.factures["in_auto_sub_1"].update(status="open", amount_paid=0)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "past_due")
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pack", 1)


def terminer_session(stripe, abonnement):
    identifiant = list(stripe.sessions)[-1]
    stripe.sessions[identifiant].update(status="complete", subscription=abonnement)
    return identifiant


def lire_session(client, cle, identifiant):
    reponse = client.get(f"/billing/session/{identifiant}", headers=entetes(cle))
    assert reponse.status_code == 200, reponse.text
    return reponse.json()


def test_la_page_de_retour_annonce_un_pack_epuise_et_rembourse(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pack"})
    db.add_all([Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero) for numero in range(1, pack_service.PACK_TOTAL + 1)])
    db.commit()
    compte = compte_de(db, cle)
    session = terminer_session(stripe, "sub_1")
    stripe.abonnement("sub_1", compte.stripe_customer_id, PRIX["pack"], statut="active")
    assert lire_session(client, cle, session)["closed"] is None
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    etat = lire_session(client, cle, session)
    assert (etat["status"], etat["access"], etat["closed"]) == ("complete", False, "sold_out")


@pytest.mark.parametrize("offre, retracte", [("pro", False), ("pack", False), ("pack", True)])
def test_la_page_de_retour_dit_qu_un_abonnement_a_pris_fin(client, db, stripe, emails, lance, offre, retracte):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_1", offre=offre)
    session = terminer_session(stripe, "sub_1")
    assert lire_session(client, cle, session)["closed"] is None
    if retracte:
        stripe.abonnements["sub_1"].update(created=int(time.time()), start_date=int(time.time()))
        assert client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).json()["status"] == "done"
        assert stripe.remboursements
    else:
        resilier(client, stripe, "sub_1", identifiant, client_stripe)
    assert lire_session(client, cle, session)["closed"] == "ended"


def test_un_pack_rembourse_par_le_support_n_est_pas_dit_epuise(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_1", offre="pack")
    session = terminer_session(stripe, "sub_1")
    assert billing_service.cancel_and_refund("sub_1") is True
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    assert stripe.remboursements
    assert lire_session(client, cle, session)["closed"] == "ended"


def test_un_nouvel_abonnement_en_attente_n_est_pas_dit_termine(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_1")
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro"})
    assert lire_session(client, cle, terminer_session(stripe, "sub_2"))["closed"] is None


@pytest.fixture
def abonne(client, db, stripe, emails, lance):
    cle = inscrire_sans_code(client, contact="titulaire@example.com")
    abonner(client, db, stripe, cle, "sub_1")
    stripe.abonnements["sub_1"].update(created=int(time.time()), start_date=int(time.time()))
    emails.clear()
    return cle


def test_une_cle_renouvelee_entre_temps_ne_resilie_rien(client, db, stripe, emails, abonne, monkeypatch):
    numero, repondre, renouvelee = compte_de(db, abonne).id, stripe.request, []

    def renouveler_pendant_la_lecture(methode, url, **options):
        if methode == "GET" and "/subscriptions/" in url and not renouvelee:
            renouvelee.append(True)
            db.query(Key).filter(Key.id == numero).update({Key.key_id: stored_key_id(nouvelle_cle())})
            db.commit()
        return repondre(methode, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", renouveler_pendant_la_lecture)
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 401
    assert renouvelee and stripe.abonnements["sub_1"]["status"] == "active"
    assert stripe.remboursements == [] and emails == []


def test_le_titulaire_recoit_aussi_l_accuse_de_reception(client, stripe, emails, abonne):
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["receipt_sent"] is True
    assert sorted(message["to"] for message in emails) == ["camille@example.com", "titulaire@example.com"]
    assert len({message["text"] for message in emails}) == 1
    assert "camille@example.com" in emails[0]["text"]


def test_une_seule_copie_si_l_adresse_est_celle_du_titulaire(client, stripe, emails, abonne):
    client.post("/billing/retractation", headers=entetes(abonne), json={**DECLARATION, "email": "Titulaire@example.com"})
    assert [message["to"].lower() for message in emails] == ["titulaire@example.com"]


def test_sans_adresse_de_contact_la_copie_part_a_l_adresse_de_facturation(client, db, stripe, emails, abonne):
    compte = compte_de(db, abonne)
    stripe.adresses[compte.stripe_customer_id] = "facturation@example.com"
    compte.contact_email = None
    db.commit()
    client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION)
    assert sorted(message["to"] for message in emails) == ["camille@example.com", "facturation@example.com"]


def test_le_titulaire_est_prevenu_aussi_quand_le_support_termine(client, stripe, emails, abonne):
    stripe.pannes.add("DELETE subscriptions")
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"
    assert "titulaire@example.com" in [message["to"] for message in emails]


def test_une_copie_non_envoyee_ne_change_pas_la_reponse(client, stripe, emails, abonne, monkeypatch):
    envoyer = email_service.send_withdrawal_receipt

    def panne_pour_le_titulaire(declaration, refunded, currency, to_email=None):
        if to_email == "titulaire@example.com":
            raise OSError("envoi impossible")
        envoyer(declaration, refunded, currency, to_email)

    monkeypatch.setattr(email_service, "send_withdrawal_receipt", panne_pour_le_titulaire)
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert (corps["status"], corps["receipt_sent"]) == ("done", True)


def lectures_de_prix(stripe):
    return [chemin for _, chemin, _ in stripe.appels if chemin.startswith("prices/")]


def test_les_tarifs_connus_restent_servis_pendant_une_actualisation(stripe, monkeypatch):
    connus = billing_service.offers()
    monkeypatch.setitem(billing_service._PRICE_CACHE, "offers", (time.monotonic() - billing_service.PRICE_CACHE_SECONDS - 1, connus))
    entree, sortie, repondre = threading.Event(), threading.Event(), stripe.request

    def lent(methode, url, **options):
        entree.set()
        assert sortie.wait(10)
        return repondre(methode, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", lent)
    stripe.appels.clear()
    actualisation = threading.Thread(target=billing_service.offers)
    actualisation.start()
    try:
        assert entree.wait(5)
        depart = time.monotonic()
        assert [billing_service.offers() for _ in range(3)] == [connus] * 3
        assert time.monotonic() - depart < 1
    finally:
        sortie.set()
        actualisation.join(10)
    assert len(lectures_de_prix(stripe)) == 3


def test_plusieurs_visiteurs_a_la_fois_ne_lisent_les_tarifs_qu_une_fois(stripe, monkeypatch):
    repondre, resultats = stripe.request, []

    def lent(methode, url, **options):
        time.sleep(0.1)
        return repondre(methode, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", lent)
    visiteurs = [threading.Thread(target=lambda: resultats.append(len(billing_service.offers()))) for _ in range(4)]
    for visiteur in visiteurs:
        visiteur.start()
    for visiteur in visiteurs:
        visiteur.join(10)
    assert resultats == [3] * 4
    assert len(lectures_de_prix(stripe)) == 3


def test_sans_tarif_connu_l_attente_est_courte(stripe, monkeypatch):
    monkeypatch.setattr(billing_service, "PRICE_WAIT_SECONDS", 0.05)
    with billing_service._PRICE_TURN:
        assert billing_service.offers() == []
    assert lectures_de_prix(stripe) == []
    assert len(billing_service.offers()) == 3


def test_apres_une_panne_les_tarifs_ne_sont_pas_redemandes_tout_de_suite(stripe, monkeypatch):
    stripe.pannes.add("GET prices")
    assert billing_service.offers() == billing_service.offers() == []
    assert len(lectures_de_prix(stripe)) == 1
    stripe.pannes.clear()
    monkeypatch.setattr(billing_service, "PRICE_RETRY_SECONDS", 0)
    assert len(billing_service.offers()) == 3


def test_une_panne_laisse_les_derniers_tarifs_connus(stripe, monkeypatch):
    connus = billing_service.offers()
    monkeypatch.setitem(billing_service._PRICE_CACHE, "offers", (time.monotonic() - billing_service.PRICE_CACHE_SECONDS - 1, connus))
    stripe.pannes.add("GET prices")
    stripe.appels.clear()
    assert billing_service.offers() == billing_service.offers() == connus
    assert len(lectures_de_prix(stripe)) == 1


def test_la_lecture_des_tarifs_n_attend_pas_plus_de_cinq_secondes(stripe, monkeypatch):
    delais, repondre = [], stripe.request

    def noter(methode, url, **options):
        delais.append(options.get("timeout"))
        return repondre(methode, url, **options)

    monkeypatch.setattr(billing_service._CLIENT, "request", noter)
    billing_service.offers()
    assert delais == [billing_service.PRICE_TIMEOUT_SECONDS] * 3 == [5] * 3
