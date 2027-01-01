import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from app.core import config
from app.db.session import SessionLocal
from app.models.billing_notice import BillingNotice
from app.models.trial_card import TrialCard
from app.services import beta_service, trial_service
from tests.conftest import entetes, inscrire
from tests.outils_paiement import abonner, changer_statut, compte_de, envoyer_evenement, inscrire_sans_code, resilier

CARTE = "EmpreinteDeCarte"


@pytest.fixture(autouse=True)
def beta_publique(monkeypatch):
    monkeypatch.setattr(config, "PUBLIC_BETA_AT", beta_service.now_utc() - timedelta(minutes=5))
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() + timedelta(days=27))


def _essayer(client, db, stripe, abonnement, carte=CARTE, cle=None, contact="nouveau@example.com"):
    cle = cle or inscrire_sans_code(client, contact=contact)
    suivant = compte_de(db, cle).stripe_customer_id or f"cus_{stripe.clients + 1}"
    stripe.cartes[f"pm_{abonnement}"] = suivant
    stripe.empreintes[suivant] = carte
    abonner(client, db, stripe, cle, abonnement, statut="trialing")
    return cle


def _demander(client, cle):
    return client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})


def test_premier_essai_accorde(client, db, stripe):
    compte = compte_de(db, _essayer(client, db, stripe, "sub_1"))
    assert (compte.status, compte.plan, compte.subscription_status) == ("active", "pro", "trialing")


def test_second_essai_avec_la_meme_carte_annule_sans_debit(client, db, stripe, emails):
    _essayer(client, db, stripe, "sub_1")
    emails.clear()
    seconde = _essayer(client, db, stripe, "sub_2", contact="autre@example.com")
    compte = compte_de(db, seconde)
    assert (compte.status, compte.subscription_status) == ("pending_payment", "canceled")
    assert stripe.abonnements["sub_2"]["status"] == "canceled"
    assert stripe.abonnements["sub_1"]["status"] == "trialing"
    assert stripe.factures == {} and stripe.remboursements == []
    assert db.query(BillingNotice).filter_by(key_id=compte.id).count() == 0
    [avis] = [email for email in emails if email["to"] == "autre@example.com"]
    assert "Rien n'a été débité" in avis["text"] and "Nothing was charged" in avis["text"]


def test_carte_retenue_apres_la_suppression_du_compte(client, db, stripe):
    premiere = _essayer(client, db, stripe, "sub_1")
    assert client.delete("/key/me", headers=entetes(premiere)).status_code == 204
    assert compte_de(db, _essayer(client, db, stripe, "sub_2")).status == "pending_payment"


def test_apres_un_refus_la_souscription_suivante_est_payee(client, db, stripe):
    _essayer(client, db, stripe, "sub_1")
    seconde = _essayer(client, db, stripe, "sub_2")
    assert _demander(client, seconde).status_code == 200
    assert not [nom for nom in stripe.derniere_session() if "trial" in nom]
    abonner(client, db, stripe, seconde, "sub_3", statut="active")
    assert compte_de(db, seconde).status == "active"


def test_page_de_retour_informee_du_refus(client, db, stripe):
    _essayer(client, db, stripe, "sub_1")
    seconde = _essayer(client, db, stripe, "sub_2")
    session = next(s for s in stripe.sessions.values() if s["customer"] == compte_de(db, seconde).stripe_customer_id)
    session |= {"status": "complete", "subscription": "sub_2"}
    reponse = client.get(f"/billing/session/{session['id']}", headers=entetes(seconde)).json()
    assert (reponse["access"], reponse["closed"]) == (False, "trial_used")


def test_autre_carte_acceptee(client, db, stripe):
    _essayer(client, db, stripe, "sub_1")
    assert compte_de(db, _essayer(client, db, stripe, "sub_2", carte=CARTE.lower())).status == "active"


def test_evenements_repetes_sans_effet(client, db, stripe):
    cle = _essayer(client, db, stripe, "sub_1")
    compte = compte_de(db, cle)
    lectures = len([1 for _, chemin, _ in stripe.appels if chemin.startswith("payment_methods")])
    for _ in range(3):
        changer_statut(client, stripe, "sub_1", compte.id, compte.stripe_customer_id, "trialing")
    assert compte_de(db, cle).status == "active"
    assert len([1 for _, chemin, _ in stripe.appels if chemin.startswith("payment_methods")]) == lectures


def test_fin_d_essai_payee_conserve_l_acces(client, db, stripe):
    cle = _essayer(client, db, stripe, "sub_1")
    compte = compte_de(db, cle)
    changer_statut(client, stripe, "sub_1", compte.id, compte.stripe_customer_id, "active")
    assert compte_de(db, cle).status == "active"


def test_abonnement_paye_avec_une_carte_deja_utilisee(client, db, stripe):
    premiere = _essayer(client, db, stripe, "sub_1")
    compte = compte_de(db, premiere)
    resilier(client, stripe, "sub_1", compte.id, compte.stripe_customer_id)
    autre = inscrire_sans_code(client)
    stripe.cartes["pm_2"] = f"cus_{stripe.clients + 1}"
    stripe.empreintes[f"cus_{stripe.clients + 1}"] = CARTE
    abonner(client, db, stripe, autre, "sub_2", statut="active")
    assert compte_de(db, autre).status == "active"


def test_testeur_prive_garde_sa_periode_offerte(client, db, stripe):
    _essayer(client, db, stripe, "sub_1")
    testeur = inscrire(client, plan=None)
    _essayer(client, db, stripe, "sub_2", cle=testeur)
    assert compte_de(db, testeur).subscription_status == "trialing"


def test_essai_deja_confirme_par_contrat_conserve(client, db, stripe):
    premiere, seconde = (_essayer(client, db, stripe, f"sub_{rang}", carte=f"carte{rang}") for rang in (1, 2))
    db.query(TrialCard).delete()
    db.commit()
    for cle, abonnement in ((premiere, "sub_1"), (seconde, "sub_2")):
        compte = compte_de(db, cle)
        stripe.empreintes[compte.stripe_customer_id] = CARTE
        changer_statut(client, stripe, abonnement, compte.id, compte.stripe_customer_id, "trialing")
        assert compte_de(db, cle).status == "active"


def _essayer_sans_carte_lisible(client, db, stripe, age=timedelta(0), cle=None):
    cle = cle or inscrire_sans_code(client)
    assert _demander(client, cle).status_code == 200
    compte = compte_de(db, cle)
    stripe.cartes["pm_illisible"] = compte.stripe_customer_id
    stripe.abonnement("sub_1", compte.stripe_customer_id, "price_pro_m", statut="trialing")["created"] -= int(age.total_seconds())
    evenement = {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"}
    return cle, envoyer_evenement(client, "checkout.session.completed", evenement)


def test_seule_la_carte_est_acceptee_au_paiement(client, db, stripe):
    assert _demander(client, inscrire_sans_code(client)).status_code == 200
    session = stripe.derniere_session()
    assert session["allowed_payment_method_types[0]"] == "card"
    assert "allowed_payment_method_types[1]" not in session


def test_carte_pas_encore_lisible_remet_la_decision_a_plus_tard(client, db, stripe):
    cle, reponse = _essayer_sans_carte_lisible(client, db, stripe)
    assert reponse.status_code == 502
    assert compte_de(db, cle).status == "pending_payment"
    assert stripe.abonnements["sub_1"]["status"] == "trialing"
    compte = compte_de(db, cle)
    stripe.empreintes[compte.stripe_customer_id] = CARTE
    assert changer_statut(client, stripe, "sub_1", compte.id, compte.stripe_customer_id, "trialing").status_code == 200
    assert compte_de(db, cle).status == "active"


def test_essai_refuse_sans_debit_si_la_carte_reste_illisible(client, db, stripe, emails):
    cle, reponse = _essayer_sans_carte_lisible(client, db, stripe, age=timedelta(hours=1))
    assert reponse.status_code == 200
    compte = compte_de(db, cle)
    assert (compte.status, compte.subscription_status) == ("pending_payment", "canceled")
    assert stripe.abonnements["sub_1"]["status"] == "canceled"
    assert stripe.factures == {} and stripe.remboursements == []
    [avis] = [email for email in emails if email["to"] == "nouveau@example.com"]
    assert "n'a pas pu être vérifiée" in avis["text"] and "could not be verified" in avis["text"]


def test_testeur_prive_garde_sa_periode_meme_sans_carte_lisible(client, db, stripe):
    cle, reponse = _essayer_sans_carte_lisible(client, db, stripe, age=timedelta(hours=1), cle=inscrire(client, plan=None))
    assert reponse.status_code == 200
    assert compte_de(db, cle).subscription_status == "trialing"


def test_stripe_injoignable_remet_la_decision_a_plus_tard(client, db, stripe):
    cle = inscrire_sans_code(client)
    client.post("/billing/checkout", headers=entetes(cle), json={"plan": "pro", "interval": "monthly"})
    compte = compte_de(db, cle)
    stripe.abonnement("sub_1", compte.stripe_customer_id, "price_pro_m", statut="trialing")
    stripe.pannes.add("GET payment_methods")
    evenement = {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"}
    assert envoyer_evenement(client, "checkout.session.completed", evenement).status_code == 502
    assert compte_de(db, cle).status == "pending_payment"


def test_empreinte_de_carte_jamais_en_clair(client, db, stripe, caplog):
    caplog.set_level(logging.DEBUG)
    _essayer(client, db, stripe, "sub_1")
    _essayer(client, db, stripe, "sub_2")
    ligne = db.query(TrialCard).one()
    assert CARTE not in ligne.card_hash and "sub_1" not in ligne.subscription_hash
    assert CARTE not in caplog.text and "sub_2" not in caplog.text


def test_demandes_simultanees_un_seul_essai(client):
    def demander(rang):
        with SessionLocal() as session:
            accorde = trial_service.claim(session, CARTE, f"sub_{rang}", beta_service.now_utc())
            session.commit()
            return accorde

    with ThreadPoolExecutor(max_workers=8) as file:
        assert sum(file.map(demander, range(8))) == 1


def test_cartes_effacees_apres_la_duree_prevue(client, db):
    maintenant = beta_service.now_utc()
    trial_service.claim(db, "ancienne", "sub_a", maintenant - timedelta(days=config.TRIAL_CARD_DAYS + 1))
    trial_service.claim(db, "recente", "sub_b", maintenant)
    db.commit()
    assert beta_service.tick(db, maintenant)["trial_cards_purged"] == 1
    assert trial_service.recorded(db, "sub_b") and not trial_service.recorded(db, "sub_a")
