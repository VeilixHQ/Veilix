import threading
from datetime import timedelta

import httpx
import pytest

from app.core import config
from app.models.key import Key
from app.services import billing_service, pack_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, abonner, changer_statut, compte_de, envoyer_evenement, inscrire_sans_code, resilier
from tests.test_facturation_durcie import lance

__all__ = ["lance"]


def session_payee(compte, abonnement):
    return {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": abonnement}


def client_prepare(client, db):
    cle = inscrire_sans_code(client)
    assert client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"}).status_code == 200
    return cle, compte_de(db, cle)


def test_le_numero_du_pack_demande_une_facture_du_pack(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a")
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    assert compte_de(db, cle).founder_number is None
    assert compte_de(db, cle).plan == "pro"

    stripe.facture_payee("sub_a", intention="pi_pack")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    assert compte_de(db, cle).founder_number == 1


def test_facture_pro_jamais_remboursee_quand_le_pack_est_epuise(client, db, lance, stripe, monkeypatch):
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 0)
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a")
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    assert stripe.remboursements == []
    assert stripe.abonnements["sub_a"]["status"] == "active"


@pytest.mark.parametrize("ligne, attendu", [
    ({"amount": 4900, "price": {"id": "price_pack"}}, True),
    ({"amount": 4900, "price": "price_pack"}, True),
    ({"amount": 4900, "pricing": {"price_details": {"price": "price_pack"}}}, True),
    ({"amount": 4900, "pricing": {"price_details": {"price": {"id": "price_pack"}}}}, True),
    ({"amount": -4900, "pricing": {"price_details": {"price": "price_pack"}}}, False),
    ({"amount": 0, "pricing": {"price_details": {"price": "price_pack"}}}, False),
    ({"amount": 3600, "pricing": {"price_details": {"price": "price_pro_a"}}}, False),
    ({"amount": 4900, "price": None, "pricing": None}, False),
])
def test_lecture_des_lignes_de_facture(stripe, ligne, attendu):
    facture = {"id": "in_1", "status": "paid", "amount_paid": 4900, "lines": {"data": [ligne]}}
    assert billing_service._invoice_paid({"latest_invoice": facture}) is attendu


@pytest.mark.parametrize("lien", [
    {"subscription": "sub_p"},
    {"subscription": {"id": "sub_p"}},
    {"parent": {"type": "subscription_details", "subscription_details": {"subscription": "sub_p"}}},
    {"parent": {"type": "subscription_details", "subscription_details": {"subscription": {"id": "sub_p"}}}},
])
def test_facture_payee_attribue_le_pack(client, db, lance, stripe, lien):
    cle = inscrire_sans_code(client)
    _, client_stripe = abonner(client, db, stripe, cle, "sub_p", offre="pack", statut="trialing")
    assert compte_de(db, cle).founder_number is None
    stripe.abonnements["sub_p"]["status"] = "active"
    facture = stripe.facture_payee("sub_p")
    assert envoyer_evenement(client, "invoice.paid", {"id": facture, "customer": client_stripe, **lien}).json() == {"status": "updated"}
    assert compte_de(db, cle).founder_number == 1


@pytest.mark.parametrize("parent", [None, {}, {"type": "quote_details", "subscription_details": None}, {"subscription_details": {"subscription": None}}])
def test_facture_sans_abonnement_ignoree(client, db, lance, stripe, parent):
    cle = inscrire_sans_code(client)
    _, client_stripe = abonner(client, db, stripe, cle, "sub_p")
    assert envoyer_evenement(client, "invoice.paid", {"id": "in_x", "customer": client_stripe, "parent": parent}).json() == {"status": "ignored"}


def test_version_de_stripe_fixee(monkeypatch):
    recus = []

    class Client:
        def request(self, *args, headers=None, **options):
            recus.append(headers)
            return httpx.Response(200, json={})

    monkeypatch.setattr(billing_service, "_CLIENT", Client())
    billing_service._request("GET", "prices/x")
    billing_service._request("POST", "refunds", {}, idempotency="abc")
    assert recus[0]["Stripe-Version"] == config.STRIPE_API_VERSION == "2026-12-16.endive"
    assert recus[1] == {"Stripe-Version": config.STRIPE_API_VERSION, "Idempotency-Key": "abc"}


def test_remboursement_du_pack_epuise_repris_apres_une_panne(client, db, lance, stripe, emails, monkeypatch):
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 0)
    cle, compte = client_prepare(client, db)
    stripe.abonnement("sub_p", compte.stripe_customer_id, PRIX["pack"], statut="active")
    evenement = session_payee(compte, "sub_p")
    stripe.pannes.add("POST refunds")
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 502
    assert stripe.abonnements["sub_p"]["status"] == "active"
    stripe.pannes.clear()
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 200
    assert stripe.abonnements["sub_p"]["status"] == "canceled"
    assert len(stripe.remboursements) == 1
    envoyer_evenement(client, "checkout.session.completed", evenement)
    assert len(stripe.remboursements) == 1
    assert compte_de(db, cle).status == "pending_payment"


def test_resiliation_reprise_sans_second_remboursement(client, db, lance, stripe, emails, monkeypatch):
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 0)
    _, compte = client_prepare(client, db)
    stripe.abonnement("sub_p", compte.stripe_customer_id, PRIX["pack"], statut="active")
    evenement = session_payee(compte, "sub_p")
    stripe.pannes.add("DELETE subscriptions")
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 502
    stripe.pannes.clear()
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 100)
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 200
    assert stripe.abonnements["sub_p"]["status"] == "canceled"
    assert len(stripe.remboursements) == 1


@pytest.mark.parametrize("motif", ["charge_disputed", "charge_already_refunded"])
def test_refus_definitif_du_remboursement_termine_quand_meme_l_abonnement(client, db, lance, stripe, monkeypatch, motif):
    avis = []
    monkeypatch.setattr(billing_service.email_service, "send_pack_sold_out", lambda *args, **options: avis.append(options["refunded"]))
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 0)
    _, compte = client_prepare(client, db)
    stripe.abonnement("sub_p", compte.stripe_customer_id, PRIX["pack"], statut="active")
    stripe.refus.add("pi_auto_sub_p")
    stripe.motif_refus = motif
    assert envoyer_evenement(client, "checkout.session.completed", session_payee(compte, "sub_p")).status_code == 200
    assert stripe.abonnements["sub_p"]["status"] == "canceled"
    assert avis == [False]


def test_refus_passager_du_remboursement_repris_plus_tard(client, db, lance, stripe, monkeypatch):
    avis = []
    monkeypatch.setattr(billing_service.email_service, "send_pack_sold_out", lambda *args, **options: avis.append(options["refunded"]))
    monkeypatch.setattr(pack_service, "PACK_TOTAL", 0)
    _, compte = client_prepare(client, db)
    stripe.abonnement("sub_p", compte.stripe_customer_id, PRIX["pack"], statut="active")
    stripe.refus.add("pi_auto_sub_p")
    stripe.motif_refus = "balance_insufficient"
    evenement = session_payee(compte, "sub_p")
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 502
    assert (stripe.abonnements["sub_p"]["status"], avis) == ("active", [])
    stripe.refus.clear()
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 200
    assert (stripe.abonnements["sub_p"]["status"], len(stripe.remboursements), len(avis)) == ("canceled", 1, 1)
    assert avis == [True]


def verrouiller_pendant(identifiant, action, changements):
    from app.db.session import SessionLocal

    resultats = []

    def lancer():
        with SessionLocal() as session:
            resultats.append(action(session))

    with SessionLocal() as autre:
        autre.query(Key).filter(Key.id == identifiant).with_for_update().one()
        fil = threading.Thread(target=lancer)
        fil.start()
        fil.join(0.7)
        assert fil.is_alive()
        autre.query(Key).filter(Key.id == identifiant).update(changements)
        autre.commit()
    fil.join(10)
    return resultats


def test_place_non_reprise_si_le_paiement_arrive_au_meme_moment(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    compte = compte_de(db, cle)
    maintenant = billing_service._now()
    compte.founder_number, compte.plan, compte.status = 7, "pack", "pending_payment"
    compte.payment_requested_at = maintenant - timedelta(days=config.PACK_SEAT_HOLD_DAYS + 1)
    identifiant = compte.id
    db.commit()
    payee = {Key.subscription_status: "active", Key.status: "active"}
    assert verrouiller_pendant(identifiant, lambda s: billing_service.release_unpaid_pack_seats(s, maintenant), payee) == [0]
    compte = compte_de(db, cle)
    assert (compte.founder_number, compte.plan) == (7, "pack")


def test_acces_non_retire_si_l_impaye_est_regle_au_meme_moment(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    compte = compte_de(db, cle)
    maintenant = billing_service._now()
    compte.subscription_status, compte.status = "past_due", "active"
    compte.past_due_since = maintenant - timedelta(days=config.PAST_DUE_GRACE_DAYS + 1)
    identifiant = compte.id
    db.commit()
    reglee = {Key.subscription_status: "active", Key.past_due_since: None}
    assert verrouiller_pendant(identifiant, lambda s: billing_service.expire_past_due(s, maintenant), reglee) == [0]
    compte = compte_de(db, cle)
    assert (compte.status, compte.past_due_since) == ("active", None)


def test_attente_limitee_quand_le_compte_est_occupe(client, db, lance, stripe, monkeypatch):
    from app.db.session import SessionLocal

    monkeypatch.setattr(billing_service, "LOCK_WAIT_MS", 200)
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a")
    db.rollback()
    with SessionLocal() as autre:
        autre.query(Key).filter(Key.id == identifiant).with_for_update().one()
        reponse = changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "canceled")
        assert reponse.status_code == 503
        autre.rollback()
    assert changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "canceled").json() == {"status": "updated"}


def test_ancienne_session_ne_touche_pas_l_abonnement_en_cours(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_vieux")
    resilier(client, stripe, "sub_vieux", identifiant, client_stripe)
    abonner(client, db, stripe, cle, "sub_neuf")
    reponse = envoyer_evenement(client, "checkout.session.completed", session_payee(compte_de(db, cle), "sub_vieux"))
    assert reponse.json() == {"status": "ignored"}
    assert compte_de(db, cle).stripe_subscription_id == "sub_neuf"
    assert stripe.remboursements == []


@pytest.mark.parametrize("type_", ["checkout.session.completed", "customer.subscription.deleted"])
def test_ancien_abonnement_ne_remplace_pas_un_impaye(client, db, lance, stripe, type_):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_vieux")
    resilier(client, stripe, "sub_vieux", identifiant, client_stripe)
    abonner(client, db, stripe, cle, "sub_neuf")
    changer_statut(client, stripe, "sub_neuf", identifiant, client_stripe, "unpaid")
    objet = session_payee(compte_de(db, cle), "sub_vieux") if type_.startswith("checkout") else {"id": "sub_vieux", "customer": client_stripe, "metadata": {}}
    assert envoyer_evenement(client, type_, objet).json() == {"status": "ignored"}
    assert compte_de(db, cle).stripe_subscription_id == "sub_neuf"
    assert compte_de(db, cle).subscription_status == "unpaid"


def test_vrai_second_abonnement_toujours_rembourse(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    _, client_stripe = abonner(client, db, stripe, cle, "sub_un")
    stripe.abonnement("sub_deux", client_stripe, PRIX["pro_mensuel"], statut="active")
    assert envoyer_evenement(client, "checkout.session.completed", session_payee(compte_de(db, cle), "sub_deux")).json() == {"status": "canceled"}
    assert stripe.abonnements["sub_deux"]["status"] == "canceled"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_auto_sub_deux"]


def test_evenements_simultanes_traites_l_un_apres_l_autre(client, db, lance, stripe, monkeypatch):
    from app.db.session import SessionLocal

    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "past_due")
    stripe.abonnements["sub_a"]["status"] = "active"
    db.rollback()
    lu, resilie = threading.Event(), threading.Event()
    origine = billing_service._request

    def lente(method, path, *args, **options):
        reponse = origine(method, path, *args, **options)
        if threading.current_thread().name == "lent" and path == "subscriptions/sub_a":
            reponse = dict(reponse)
            lu.set()
            resilie.wait(1.5)
        return reponse

    monkeypatch.setattr(billing_service, "_request", lente)

    def traiter():
        with SessionLocal() as session:
            billing_service.handle_event(session, {"type": "customer.subscription.updated", "data": {"object": {"id": "sub_a", "customer": client_stripe, "metadata": {}}}})

    premier = threading.Thread(target=traiter, name="lent")
    premier.start()
    assert lu.wait(5)
    stripe.abonnements["sub_a"]["status"] = "canceled"

    def suivant():
        traiter()
        resilie.set()

    second = threading.Thread(target=suivant, name="rapide")
    second.start()
    premier.join(10)
    second.join(10)
    db.expire_all()
    compte = db.get(Key, identifiant)
    assert (compte.subscription_status, compte.status) == ("canceled", "pending_payment")


def litige(intention):
    return {"id": "dp_1", "object": "dispute", "status": "needs_response", "customer": None, "charge": "ch_1", "payment_intent": intention}


def test_paiement_repris_par_la_banque_termine_l_abonnement(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_p", offre="pack")
    assert compte_de(db, cle).founder_number == 1
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige("pi_auto_sub_p")).json() == {"status": "canceled"}
    compte = compte_de(db, cle)
    assert (compte.subscription_status, compte.status, compte.founder_number) == ("canceled", "pending_payment", None)
    assert stripe.abonnements["sub_p"]["status"] == "canceled"
    assert stripe.remboursements == []
    assert client.get("/alias", headers=entetes(cle)).status_code == 402
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige("pi_auto_sub_p")).status_code == 200


def test_litige_sur_un_ancien_abonnement_laisse_le_nouveau(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_vieux")
    resilier(client, stripe, "sub_vieux", identifiant, client_stripe)
    abonner(client, db, stripe, cle, "sub_neuf")
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige("pi_auto_sub_vieux")).json() == {"status": "canceled"}
    compte = compte_de(db, cle)
    assert (compte.stripe_subscription_id, compte.subscription_status, compte.status) == ("sub_neuf", "active", "active")


@pytest.mark.parametrize("intention", [None, "pi_inconnu", {"id": "pi_inconnu"}])
def test_litige_sans_facture_ignore(client, lance, stripe, intention):
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige(intention)).json() == {"status": "ignored"}


def test_litige_repris_si_stripe_est_en_panne(client, db, lance, stripe):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_p")
    stripe.pannes.add("DELETE subscriptions")
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige("pi_auto_sub_p")).status_code == 502
    assert compte_de(db, cle).status == "active"
    stripe.pannes.clear()
    assert envoyer_evenement(client, "charge.dispute.funds_withdrawn", litige("pi_auto_sub_p")).json() == {"status": "canceled"}
    assert compte_de(db, cle).status == "pending_payment"
