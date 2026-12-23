from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import OperationalError

from app.core import config
from app.services import beta_service, billing_service, email_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, abonner, compte_de, envoyer_evenement, inscrire_sans_code
from tests.test_retractation import DECLARATION, DEMANDE, dater


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


def commander(client, cle, offre="pro"):
    reponse = client.post("/billing/checkout", headers=entetes(cle), json={"plan": offre, "interval": "yearly"})
    assert reponse.status_code == 200, reponse.text


def clore(stripe, statut):
    for session in stripe.sessions.values():
        session["status"] = statut


def support(emails):
    return [e for e in emails if e["to"] == "support@veilix.fr"]


def retracter(client, cle):
    return client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION)


@pytest.mark.parametrize("type_", ["customer.subscription.updated", "checkout.session.completed", "invoice.paid"])
def test_un_evenement_ne_rattache_jamais_un_client_a_un_compte_qui_n_en_a_pas(client, db, stripe, emails, type_):
    compte = compte_de(db, inscrire_sans_code(client))
    stripe.abonnement("sub_autre", "cus_autre", PRIX["pro_annuel"], statut="active")
    objets = {
        "customer.subscription.updated": {"id": "sub_autre", "customer": "cus_autre", "metadata": {"veilix_key": str(compte.id)}},
        "checkout.session.completed": {"client_reference_id": str(compte.id), "customer": "cus_autre", "subscription": "sub_autre"},
        "invoice.paid": {"id": "in_auto_sub_autre", "customer": "cus_autre", "subscription": "sub_autre"},
    }
    assert envoyer_evenement(client, type_, objets[type_]).json() == {"status": "ignored"}
    db.refresh(compte)
    assert (compte.status, compte.stripe_customer_id, compte.stripe_subscription_id, compte.subscription_status) == ("pending_payment", None, None, None)
    assert stripe.abonnements["sub_autre"]["status"] == "active"
    if type_ != "invoice.paid":
        assert envoyer_evenement(client, type_, objets[type_]).json() == {"status": "ignored"}
        assert len(support(emails)) == 1 and "cus_autre" in support(emails)[0]["text"]


def test_un_compte_qui_reprend_un_numero_ne_recoit_pas_l_ancien_client(client, db, stripe):
    from app.models.key import Key

    premier = inscrire_sans_code(client)
    commander(client, premier)
    numero = compte_de(db, premier).id
    db.delete(compte_de(db, premier))
    db.commit()
    second = inscrire_sans_code(client, contact="second@example.com")
    db.query(Key).filter(Key.id == compte_de(db, second).id).update({Key.id: numero})
    db.commit()
    billing_service.forget_prepared(numero)
    commander(client, second)
    assert len(stripe.cles_clients) == 2 and len(set(stripe.cles_clients)) == 2


def test_la_creation_du_client_reprise_apres_une_panne_garde_la_meme_reference(client, db, stripe):
    cle = inscrire_sans_code(client)
    commander(client, cle)
    compte = compte_de(db, cle)
    compte.stripe_customer_id = None
    db.commit()
    billing_service.forget_prepared(compte.id)
    commander(client, cle)
    assert len(stripe.cles_clients) == 2 and len(set(stripe.cles_clients)) == 1
    assert compte.key_id not in stripe.cles_clients[0]


def test_un_remboursement_echoue_n_est_jamais_tenu_pour_fait(client, stripe, emails):
    stripe.abonnement("sub_f", "cus_f", PRIX["pro_annuel"], statut="active")
    stripe.statut_remboursement = "failed"
    assert billing_service.cancel_and_refund("sub_f") is False
    assert billing_service.cancel_and_refund("sub_f") is False
    assert len({r["idempotence"] for r in stripe.remboursements}) == 2
    assert stripe.abonnements["sub_f"]["status"] == "canceled"
    assert len(support(emails)) == 2 and "in_auto_sub_f" in support(emails)[0]["text"] and "48,00 €" in support(emails)[0]["text"]
    stripe.statut_remboursement = "succeeded"
    assert billing_service.cancel_and_refund("sub_f") is True
    assert len(support(emails)) == 2


def test_une_alerte_non_partie_laisse_le_remboursement_a_reprendre(client, stripe, monkeypatch):
    def panne(*_args, **_options):
        raise email_service.SendError("panne")

    stripe.abonnement("sub_f", "cus_f", PRIX["pro_annuel"], statut="active")
    stripe.statut_remboursement = "failed"
    monkeypatch.setattr(email_service, "send_message", panne)
    with pytest.raises(HTTPException) as erreur:
        billing_service.cancel_and_refund("sub_f")
    assert erreur.value.status_code == 502
    assert stripe.abonnements["sub_f"]["status"] == "active"


def test_un_refus_passager_previent_le_support_une_seule_fois(client, stripe, emails):
    stripe.abonnement("sub_f", "cus_f", PRIX["pro_annuel"], statut="active")
    stripe.refus.add("pi_auto_sub_f")
    stripe.motif_refus = "balance_insufficient"
    for _ in range(3):
        with pytest.raises(billing_service.StripeRefused):
            billing_service.cancel_and_refund("sub_f")
    assert len(support(emails)) == 1
    stripe.refus.clear()
    assert billing_service.cancel_and_refund("sub_f") is True


def test_un_remboursement_partiel_est_complete_avant_d_etre_annonce(client, stripe, emails):
    stripe.abonnement("sub_p", "cus_p", PRIX["pro_annuel"], statut="active")
    stripe.remboursements.append({"id": "re_0", "payment_intent": "pi_auto_sub_p", "amount": 1000, "status": "succeeded"})
    assert billing_service.cancel_and_refund("sub_p") is True
    assert [int(r["amount"]) for r in stripe.remboursements] == [1000, 3800]
    assert billing_service.cancel_and_refund("sub_p") is True
    assert len(stripe.remboursements) == 2 and emails == []


def test_un_paiement_introuvable_previent_le_support(client, stripe, emails):
    stripe.abonnement("sub_i", "cus_i", PRIX["pro_annuel"], statut="active")
    stripe.factures["in_auto_sub_i"]["payment_intent"] = None
    assert billing_service.cancel_and_refund("sub_i") is False
    assert len(support(emails)) == 1


def test_un_remboursement_qui_echoue_plus_tard_previent_le_support(client, stripe, emails):
    remboursement = {"id": "re_1", "object": "refund", "status": "failed", "amount": 4900, "currency": "eur", "payment_intent": "pi_1"}
    assert envoyer_evenement(client, "refund.failed", remboursement).json() == {"status": "alerted"}
    assert len(support(emails)) == 1
    assert "49,00 €" in support(emails)[0]["text"] and "re_1" in support(emails)[0]["text"]


def test_une_alerte_de_remboursement_non_envoyee_est_redemandee_a_stripe(client, stripe, monkeypatch):
    def panne(*_args, **_options):
        raise email_service.SendError("panne")

    monkeypatch.setattr(email_service, "send_message", panne)
    assert envoyer_evenement(client, "refund.failed", {"id": "re_1", "amount": 4900, "currency": "eur"}).status_code == 502


@pytest.mark.parametrize("purge", [beta_service.release_abandoned_signups, beta_service.release_unpaid])
def test_la_purge_garde_un_compte_paye_dont_l_evenement_n_est_pas_arrive(client, db, stripe, purge):
    from app.models.access_code import AccessCode

    cle = inscrire_sans_code(client)
    commander(client, cle)
    compte = compte_de(db, cle)
    if purge is beta_service.release_unpaid:
        db.add(AccessCode(code_hash="c" * 64, phase="public", status="used", key_id=compte.id, created_at=beta_service.now_utc(), expires_at=beta_service.now_utc()))
        db.commit()
    clore(stripe, "complete")
    stripe.abonnement("sub_paye", compte.stripe_customer_id, PRIX["pro_annuel"], statut="active")
    plus_tard = beta_service.now_utc() + timedelta(days=30)
    assert purge(db, plus_tard) == 0
    assert stripe.abonnements["sub_paye"]["status"] == "active"
    assert compte_de(db, cle).id == compte.id
    stripe.abonnements["sub_paye"]["status"] = "canceled"
    assert purge(db, plus_tard) == 1


def test_la_purge_relit_un_compte_qui_vient_de_devenir_actif(client, db, stripe, monkeypatch):
    from app.db.session import SessionLocal

    cles = [inscrire_sans_code(client, contact=f"n{numero}@example.com") for numero in range(2)]
    commander(client, cles[0])
    clore(stripe, "expired")
    dernier = compte_de(db, cles[1]).id
    origine = beta_service.delete_account

    def supprimer(session, compte):
        with SessionLocal() as autre:
            autre.execute(text("UPDATE keys SET status = 'active' WHERE id = :id"), {"id": dernier})
            autre.commit()
        origine(session, compte)

    monkeypatch.setattr(beta_service, "delete_account", supprimer)
    assert beta_service.release_abandoned_signups(db, beta_service.now_utc() + timedelta(days=30)) == 1
    with SessionLocal() as autre:
        assert autre.execute(text("SELECT status FROM keys WHERE id = :id FOR UPDATE NOWAIT"), {"id": dernier}).scalar() == "active"


def test_une_erreur_de_base_n_arrete_pas_la_purge_des_comptes_suivants(client, db, stripe, monkeypatch):
    cles = [inscrire_sans_code(client, contact=f"n{numero}@example.com") for numero in range(2)]
    premier = compte_de(db, cles[0]).id
    origine = beta_service.delete_account

    def supprimer(session, compte):
        if compte.id == premier:
            raise OperationalError("DELETE", {}, Exception("verrou"))
        origine(session, compte)

    monkeypatch.setattr(beta_service, "delete_account", supprimer)
    assert beta_service.release_abandoned_signups(db, beta_service.now_utc() + timedelta(days=30)) == 1
    assert compte_de(db, cles[0]).id == premier


def test_supprimer_un_compte_qui_n_a_rien_paye_efface_le_client_stripe(client, db, stripe):
    cle = inscrire_sans_code(client)
    commander(client, cle)
    client_stripe = compte_de(db, cle).stripe_customer_id
    stripe.abonnement("sub_essai", client_stripe, PRIX["pro_annuel"], statut="trialing")
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert stripe.abonnements["sub_essai"]["status"] == "canceled"
    assert stripe.clients_supprimes == {client_stripe}


def test_supprimer_un_compte_qui_a_paye_garde_la_facture_et_retire_la_carte(client, db, stripe):
    cle = inscrire_sans_code(client)
    _, client_stripe = abonner(client, db, stripe, cle, "sub_1")
    stripe.cartes = {"pm_1": client_stripe, "pm_autre": "cus_autre"}
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert stripe.clients_supprimes == set()
    assert stripe.cartes == {"pm_autre": "cus_autre"}


def test_une_carte_que_stripe_refuse_de_retirer_ne_bloque_pas_la_suppression(client, db, stripe):
    cle = inscrire_sans_code(client)
    _, client_stripe = abonner(client, db, stripe, cle, "sub_1")
    stripe.cartes = {"pm_1": client_stripe, "pm_2": client_stripe}
    stripe.refus.add("pm_1")
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert list(stripe.cartes) == ["pm_1"]


def test_un_client_stripe_non_efface_garde_le_compte_pour_un_nouvel_essai(client, db, stripe):
    cle = inscrire_sans_code(client)
    commander(client, cle)
    stripe.pannes.add("DELETE customers")
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 502
    assert compte_de(db, cle).stripe_customer_id
    stripe.pannes.clear()
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert len(stripe.clients_supprimes) == 1


def test_un_client_stripe_deja_efface_ne_bloque_pas_la_suppression(client, db, stripe):
    cle = inscrire_sans_code(client)
    commander(client, cle)
    stripe.clients_supprimes.add(compte_de(db, cle).stripe_customer_id)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204


def racheter(client, db, stripe, cle, abonnement):
    abonner(client, db, stripe, cle, abonnement)
    dater(stripe, abonnement, jours=2)


def test_la_seconde_retractation_remboursable_passe_par_le_support(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    racheter(client, db, stripe, cle, "sub_1")
    assert retracter(client, cle).json()["status"] == "done"
    racheter(client, db, stripe, cle, "sub_2")
    emails.clear()
    reponse = retracter(client, cle)
    assert reponse.status_code == 200 and reponse.json()["status"] == "received"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_auto_sub_1"]
    assert stripe.abonnements["sub_2"]["status"] == "canceled"
    assert compte_de(db, cle).status == "pending_payment"
    texte = support(emails)[0]["text"]
    assert "in_auto_sub_2" in texte and "déjà été demandée" in texte
    client_final = next(e["text"] for e in emails if e["to"] == DECLARATION["email"])
    assert "au plus tard 14 jours" in client_final
    assert retracter(client, cle).json()["status"] == "received"
    assert len(stripe.remboursements) == 1


def test_un_remboursement_echoue_se_reprend_sur_le_meme_contrat(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    racheter(client, db, stripe, cle, "sub_1")
    stripe.statut_remboursement = "failed"
    assert retracter(client, cle).json()["status"] == "received"
    stripe.statut_remboursement = "succeeded"
    assert retracter(client, cle).json()["status"] == "done"


def test_une_retractation_sans_paiement_ne_compte_pas(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_essai", statut="trialing")
    dater(stripe, "sub_essai", jours=2, essai=14)
    assert retracter(client, cle).json()["status"] == "done"
    racheter(client, db, stripe, cle, "sub_1")
    assert retracter(client, cle).json() | {"submitted_at": ""} == {"status": "done", "submitted_at": "", "refunded": 4800, "currency": "eur", "receipt_sent": True}


def test_sans_reponse_de_stripe_sur_le_passe_le_support_decide(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    racheter(client, db, stripe, cle, "sub_1")
    stripe.pannes.add("POST subscriptions")
    assert retracter(client, cle).json()["status"] == "received"
    assert stripe.remboursements == [] and stripe.abonnements["sub_1"]["status"] == "canceled"
    assert "in_auto_sub_1" in support(emails)[0]["text"]


def demander(client, numero, **champs):
    return client.post("/billing/retractation/demande", json={**DEMANDE, **champs}, headers={"X-Forwarded-For": f"203.0.113.{numero}"})


@pytest.mark.parametrize("variantes", [
    ["camille+1@gmail.com", "c.amille+2@gmail.com", "camille+3@googlemail.com", "CAMILLE@gmail.com"],
    ["camille@exemple.fr", "camille+1@exemple.fr", "camille+2@exemple.fr", "camille+3@exemple.fr"],
])
def test_les_variantes_d_une_adresse_partagent_la_meme_limite(client, stripe, emails, variantes):
    codes = [demander(client, numero, email=adresse).status_code for numero, adresse in enumerate(variantes, 1)]
    assert codes == [200, 200, 200, 429]


def test_le_formulaire_a_une_limite_generale_qui_oriente_vers_le_support(client, stripe, emails, monkeypatch):
    from app.routes import billing

    monkeypatch.setattr(billing, "WITHDRAWAL_FORMS_PER_DAY", 2)
    reponses = [demander(client, numero, email=f"personne{numero}@example.com") for numero in range(1, 4)]
    assert [r.status_code for r in reponses] == [200, 200, 429]
    assert "support@veilix.fr" in reponses[2].json()["detail"]
    assert len(support(emails)) == 2


def test_le_support_sait_qu_une_demande_sans_cle_n_est_pas_verifiee(client, stripe, emails):
    assert demander(client, 1).status_code == 200
    assert "identité non vérifiée" in support(emails)[0]["text"]
