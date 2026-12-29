import time
from datetime import date, datetime, timedelta, timezone

import pytest

from app.core import config
from app.services import beta_service, billing_service, withdrawal_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, abonner, compte_de, inscrire_sans_code

DECLARATION = {"name": "Camille Martin", "email": "camille@example.com"}
DEMANDE = {**DECLARATION, "payment_email": "paiement@example.com", "offer": "pro-annuel", "subscribed_on": "2027-01-10"}
JOUR = 86400


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


@pytest.fixture
def abonne(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    dater(stripe, "sub_1", jours=2)
    emails.clear()
    return cle


def dater(stripe, abonnement, jours, essai=None):
    debut = int(time.time()) - jours * JOUR
    stripe.abonnements[abonnement].update(created=debut, start_date=debut, trial_end=debut + essai * JOUR if essai else None)


def test_le_dernier_jour_tombe_quatorze_jours_apres():
    assert withdrawal_service.last_day(date(2027, 1, 5)) == date(2027, 1, 19)


@pytest.mark.parametrize("debut, attendu", [
    (date(2027, 1, 9), date(2027, 1, 25)),
    (date(2027, 1, 10), date(2027, 1, 25)),
    (date(2026, 12, 18), date(2027, 1, 4)),
    (date(2027, 3, 13), date(2027, 3, 30)),
    (date(2027, 4, 22), date(2027, 5, 7)),
    (date(2027, 6, 30), date(2027, 7, 15)),
])
def test_un_delai_fini_un_week_end_ou_un_jour_ferie_est_prolonge(debut, attendu):
    assert withdrawal_service.last_day(debut) == attendu


def test_l_etat_annonce_le_contrat_et_la_date_limite(client, stripe, abonne):
    etat = client.get("/billing/retractation", headers=entetes(abonne)).json()
    assert etat["eligible"] is True and etat["reason"] is None
    assert etat["offer"] == "pro-mensuel"
    assert etat["refundable"] == 4800 and etat["currency"] == "eur"
    debut = datetime.fromtimestamp(stripe.abonnements["sub_1"]["created"], timezone.utc).replace(tzinfo=None)
    assert etat["subscribed_on"] == withdrawal_service.paris(debut).date().isoformat()
    assert etat["last_day"] == withdrawal_service.last_day(withdrawal_service.paris(debut).date()).isoformat()


def test_sans_abonnement_rien_a_retracter(client, stripe):
    cle = inscrire_sans_code(client)
    etat = client.get("/billing/retractation", headers=entetes(cle)).json()
    assert etat["eligible"] is False and etat["reason"] == "none"
    assert client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).status_code == 409


def test_la_retractation_resilie_rembourse_et_accuse_reception(client, db, stripe, emails, abonne):
    reponse = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION)
    assert reponse.status_code == 200, reponse.text
    corps = reponse.json()
    assert (corps["status"], corps["refunded"], corps["currency"], corps["receipt_sent"]) == ("done", 4800, "eur", True)
    assert corps["submitted_at"].endswith("Z")
    assert stripe.abonnements["sub_1"]["status"] == "canceled"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_auto_sub_1"]
    compte = compte_de(db, abonne)
    assert (compte.subscription_status, compte.status) == ("canceled", "pending_payment")
    [accuse] = [e for e in emails if e["to"] == DECLARATION["email"]]
    francais, _, anglais = accuse["text"].partition("\n\n--\n\n")
    for attendu in ("Camille Martin", "camille@example.com", "Pro mensuel", "heure de Paris", "48,00 €"):
        assert attendu in francais
    for attendu in ("Camille Martin", "camille@example.com", "Pro, monthly", "Paris time", "€48.00"):
        assert attendu in anglais


def test_toutes_les_factures_du_contrat_sont_remboursees(client, stripe, abonne):
    stripe.facture_payee("sub_1", montant=900, intention="pi_complement")
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert corps["refunded"] == 5700
    assert {r["payment_intent"] for r in stripe.remboursements} == {"pi_auto_sub_1", "pi_complement"}


def test_une_facture_payee_pendant_la_retractation_est_aussi_rendue(client, stripe, abonne, monkeypatch):
    resilier = billing_service._cancel

    def payer_puis_resilier(abonnement):
        stripe.facture_payee(abonnement, montant=3095, intention="pi_tardif")
        resilier(abonnement)

    monkeypatch.setattr(billing_service, "_cancel", payer_puis_resilier)
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert (corps["status"], corps["refunded"]) == ("done", 4800 + 3095)
    assert "pi_tardif" in [r["payment_intent"] for r in stripe.remboursements]


def test_une_adresse_illisible_n_empeche_pas_de_noter_la_transmission_au_support(client, stripe, abonne):
    stripe.pannes.add("GET customers")
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"
    assert stripe.abonnements["sub_1"]["metadata"] == {billing_service.WITHDRAWAL_MARK: billing_service.HANDED_TO_SUPPORT}


def test_une_facture_deja_remboursee_ne_l_est_pas_deux_fois(client, stripe, abonne):
    stripe.remboursements.append({"id": "re_0", "payment_intent": "pi_auto_sub_1", "amount": 4800, "status": "succeeded"})
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert corps["status"] == "done" and len(stripe.remboursements) == 1


def test_un_remboursement_partiel_est_complete(client, stripe, abonne):
    stripe.remboursements.append({"id": "re_0", "payment_intent": "pi_auto_sub_1", "amount": 1000, "status": "succeeded"})
    client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION)
    assert stripe.remboursements[-1]["amount"] == "3800"


def test_pendant_l_essai_rien_n_est_a_rembourser(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_essai", statut="trialing")
    dater(stripe, "sub_essai", jours=5, essai=14)
    emails.clear()
    corps = client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).json()
    assert (corps["status"], corps["refunded"]) == ("done", 0)
    assert stripe.abonnements["sub_essai"]["status"] == "canceled" and stripe.remboursements == []
    assert "aucun montant" in emails[0]["text"].lower()


def test_le_delai_court_des_la_souscription_essai_compris(client, stripe, abonne):
    dater(stripe, "sub_1", jours=10, essai=14)
    etat = client.get("/billing/retractation", headers=entetes(abonne)).json()
    debut = datetime.fromtimestamp(stripe.abonnements["sub_1"]["start_date"], timezone.utc).replace(tzinfo=None)
    assert etat["eligible"] is True
    assert etat["last_day"] == withdrawal_service.last_day(withdrawal_service.paris(debut).date()).isoformat()


def test_le_premier_paiement_n_ouvre_pas_de_nouveau_delai(client, stripe, emails, abonne):
    dater(stripe, "sub_1", jours=25, essai=14)
    assert client.get("/billing/retractation", headers=entetes(abonne)).json()["reason"] == "expired"
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 409
    assert stripe.abonnements["sub_1"]["status"] == "active" and stripe.remboursements == [] and emails == []


@pytest.mark.parametrize("jours, accepte", [(10, True), (40, False), (95, False)])
def test_un_testeur_a_quatorze_jours_des_la_souscription(client, stripe, abonne, jours, accepte):
    dater(stripe, "sub_1", jours=jours, essai=90)
    assert client.get("/billing/retractation", headers=entetes(abonne)).json()["eligible"] is accepte


def test_hors_delai_la_retractation_est_refusee_sans_rien_toucher(client, stripe, emails, abonne):
    dater(stripe, "sub_1", jours=40, essai=14)
    etat = client.get("/billing/retractation", headers=entetes(abonne)).json()
    assert etat["eligible"] is False and etat["reason"] == "expired"
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 409
    assert stripe.abonnements["sub_1"]["status"] == "active" and stripe.remboursements == [] and emails == []


@pytest.mark.parametrize("panne", ["GET subscriptions", "DELETE subscriptions", "POST refunds", "GET invoices"])
def test_une_panne_de_stripe_ne_perd_pas_la_declaration(client, stripe, emails, abonne, panne):
    stripe.pannes.add(panne)
    reponse = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION)
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["status"] == "received" and reponse.json()["receipt_sent"] is True
    accuse, alerte = (next(e for e in emails if e["to"] == destinataire) for destinataire in (DECLARATION["email"], "support@veilix.fr"))
    assert "Camille Martin" in accuse["text"] and "14 jours" in accuse["text"]
    assert "sub_1" in alerte["text"]


def test_une_panne_d_e_mail_n_empeche_pas_la_retractation(client, stripe, abonne, monkeypatch):
    from app.services import email_service

    def panne(*_args, **_options):
        raise email_service.SendError("panne")

    monkeypatch.setattr(email_service, "send_message", panne)
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert (corps["status"], corps["receipt_sent"]) == ("done", False)
    assert stripe.abonnements["sub_1"]["status"] == "canceled"


def test_un_remboursement_reste_possible_apres_une_resiliation_interrompue(client, stripe, abonne, monkeypatch):
    from app.services import email_service

    envoyer = email_service.send_message

    def panne(*_args, **_options):
        raise email_service.SendError("panne")

    stripe.pannes.add("POST refunds")
    monkeypatch.setattr(email_service, "send_message", panne)
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 502
    assert stripe.abonnements["sub_1"]["status"] == "canceled" and stripe.remboursements == []

    stripe.pannes.clear()
    monkeypatch.setattr(email_service, "send_message", envoyer)
    assert client.get("/billing/retractation", headers=entetes(abonne)).json()["refundable"] == 4800
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert (corps["status"], corps["refunded"], len(stripe.remboursements)) == ("done", 4800, 1)
    assert client.get("/billing/retractation", headers=entetes(abonne)).json()["reason"] == "ended"


def test_une_place_de_pack_est_liberee(client, db, stripe):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_pack", offre="pack")
    dater(stripe, "sub_pack", jours=1)
    assert compte_de(db, cle).founder_number is not None
    assert client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).status_code == 200
    assert compte_de(db, cle).founder_number is None


def test_la_cle_est_obligatoire(client, stripe):
    assert client.get("/billing/retractation").status_code == 422
    assert client.post("/billing/retractation", json=DECLARATION).status_code == 422


@pytest.mark.parametrize("nom", ["", "   ", "a" * 101, "Bonjour\nBcc: x", "Voir https://piege.example", "www.piege.example", "x@piege.example"])
def test_un_nom_piege_est_refuse(client, stripe, emails, abonne, nom):
    emails.clear()
    assert client.post("/billing/retractation", headers=entetes(abonne), json={**DECLARATION, "name": nom}).status_code == 422
    assert client.post("/billing/retractation/demande", json={**DEMANDE, "name": nom}).status_code == 422
    assert emails == []


def test_une_demande_sans_cle_previent_le_support_et_accuse_reception(client, stripe, emails):
    reponse = client.post("/billing/retractation/demande", json=DEMANDE)
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["status"] == "received" and reponse.json()["receipt_sent"] is True
    par_destinataire = {e["to"]: e for e in emails}
    assert set(par_destinataire) == {"support@veilix.fr", "camille@example.com"}
    for texte in (e["text"] for e in emails):
        assert "Camille Martin" in texte and "Pro annuel" in texte and "10 janvier 2027" in texte
    assert "paiement@example.com" in par_destinataire["support@veilix.fr"]["text"]
    assert stripe.appels == []


def test_une_demande_sans_cle_non_transmise_n_est_pas_annoncee_comme_recue(client, stripe, monkeypatch):
    from app.services import email_service

    def panne(*_args, **_options):
        raise email_service.SendError("panne")

    monkeypatch.setattr(email_service, "send_message", panne)
    assert client.post("/billing/retractation/demande", json=DEMANDE).status_code == 502


def test_une_meme_adresse_ne_peut_pas_etre_inondee(client, stripe, emails):
    codes = [client.post("/billing/retractation/demande", json=DEMANDE, headers={"X-Forwarded-For": f"203.0.113.{n}"}).status_code for n in range(1, 6)]
    assert codes[:3] == [200, 200, 200] and codes[3:] == [429, 429]


def test_avant_l_ouverture_du_paiement_les_routes_repondent_ferme(client, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    assert client.get("/billing/retractation", headers=entetes(cle)).status_code == 503
    assert client.post("/billing/retractation/demande", json=DEMANDE).status_code == 503


def test_les_journaux_ne_contiennent_pas_l_identite(client, stripe, abonne, caplog):
    stripe.pannes.add("DELETE subscriptions")
    client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION)
    assert "Camille" not in caplog.text and "camille@" not in caplog.text


def test_un_abonnement_au_prix_du_pack_est_nomme(client, db, stripe):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_p", offre="pack")
    dater(stripe, "sub_p", jours=1)
    assert stripe.abonnements["sub_p"]["items"]["data"][0]["price"]["id"] == PRIX["pack"]
    assert client.get("/billing/retractation", headers=entetes(cle)).json()["offer"] == "pack"


def test_une_facture_en_preparation_ou_impayee_n_est_plus_encaissee(client, stripe, abonne):
    for statut in ("draft", "open"):
        stripe.factures[f"in_{statut}"] = {"id": f"in_{statut}", "amount_paid": 0, "status": statut, "subscription": "sub_1", "currency": "eur"}
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "done"
    assert {stripe.factures[f"in_{statut}"]["status"] for statut in ("draft", "open")} == {"void"}


def test_supprimer_son_compte_arrete_aussi_la_facture_en_preparation(client, stripe, abonne):
    stripe.factures["in_draft"] = {"id": "in_draft", "amount_paid": 0, "status": "draft", "subscription": "sub_1", "currency": "eur"}
    assert client.delete("/key/me", headers=entetes(abonne)).status_code == 204
    assert stripe.factures["in_draft"]["status"] == "void"


def test_un_remboursement_refuse_n_empeche_pas_les_autres(client, stripe, emails, abonne):
    stripe.facture_payee("sub_1", montant=900, intention="pi_complement")
    stripe.refus.add("pi_auto_sub_1")
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert corps["status"] == "received"
    assert [r["payment_intent"] for r in stripe.remboursements] == ["pi_complement"]
    alerte = next(e for e in emails if e["to"] == "support@veilix.fr")
    assert "9,00 €" in alerte["text"] and "in_auto_sub_1" in alerte["text"]


def test_un_remboursement_echoue_n_est_pas_annonce_comme_fait(client, stripe, abonne):
    stripe.statut_remboursement = "failed"
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"


def test_une_erreur_de_base_apres_le_remboursement_ne_le_cache_pas(client, stripe, abonne, monkeypatch):
    from app.services import billing_service

    def panne(*_args, **_options):
        raise RuntimeError("base")

    monkeypatch.setattr(billing_service, "apply_subscription", panne)
    corps = client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()
    assert (corps["status"], corps["refunded"]) == ("done", 4800)


def test_une_erreur_imprevue_previent_le_support(client, stripe, emails, abonne, monkeypatch):
    from app.services import billing_service

    def panne(*_args, **_options):
        raise RuntimeError("imprévu")

    monkeypatch.setattr(billing_service, "refund", panne)
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"
    assert "support@veilix.fr" in {e["to"] for e in emails}


@pytest.mark.parametrize("nom", ["Ouvrez veilix-secours.com ce soir", "Appelez le 0899123456", "Camille\u202e Martin"])
def test_un_nom_ne_peut_porter_ni_lien_ni_numero(client, stripe, emails, nom):
    assert client.post("/billing/retractation/demande", json={**DEMANDE, "name": nom}).status_code == 422
    assert emails == []


@pytest.mark.parametrize("nom", ["Jean-Pierre O’Brien", "Éloïse d'Arc", "J. R. Martin", "李小龙", "Zoë Müller Jr."])
def test_les_vrais_noms_sont_acceptes(client, stripe, nom):
    assert client.post("/billing/retractation/demande", json={**DEMANDE, "name": nom}).status_code == 200


def test_un_abonnement_deja_termine_est_signale_comme_tel(client, abonne):
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 200
    assert client.get("/billing/retractation", headers=entetes(abonne)).json()["reason"] == "ended"


def test_une_demande_non_verifiee_ne_promet_pas_le_remboursement(client, stripe, emails):
    client.post("/billing/retractation/demande", json=DEMANDE)
    accuse = next(e for e in emails if e["to"] == "camille@example.com")
    assert "dans le délai" in accuse["text"] and "within the withdrawal period" in accuse["text"]


def supprimer(client, cle):
    return client.delete("/key/me", headers=entetes(cle)).status_code


def test_se_retracter_puis_supprimer_son_compte_rembourse_une_seule_fois(client, stripe, emails, abonne):
    reponses = [client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json() for _ in range(2)]
    assert supprimer(client, abonne) == 204
    assert reponses[0]["refunded"] == 4800 and len(stripe.remboursements) == 1
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 401
    assert stripe.abonnements["sub_1"]["status"] == "canceled" and "cus_1" not in stripe.clients_supprimes
    assert [e["to"] for e in emails].count(DECLARATION["email"]) == 1


def test_supprimer_sans_se_retracter_ne_rembourse_rien(client, stripe, abonne):
    assert supprimer(client, abonne) == 204
    assert stripe.remboursements == [] and stripe.abonnements["sub_1"]["status"] == "canceled"


def test_une_retractation_transmise_au_support_survit_a_la_suppression(client, stripe, emails, abonne):
    stripe.refus.add("pi_auto_sub_1")
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"
    assert supprimer(client, abonne) == 204
    alerte = next(e for e in emails if e["to"] == "support@veilix.fr")
    assert DECLARATION["email"] in alerte["text"] and "sub_1" in alerte["text"]
    assert stripe.abonnements["sub_1"]["metadata"][billing_service.WITHDRAWAL_MARK] == billing_service.HANDED_TO_SUPPORT
    assert "cus_1" not in stripe.clients_supprimes


def test_apres_le_delai_supprimer_son_compte_ne_rembourse_rien(client, stripe, abonne):
    dater(stripe, "sub_1", jours=40)
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).status_code == 409
    assert supprimer(client, abonne) == 204 and stripe.remboursements == []


def deux_a_la_fois(client, cle):
    from concurrent.futures import ThreadPoolExecutor

    with ThreadPoolExecutor(2) as fils:
        return list(fils.map(lambda _: client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION), range(2)))


def test_deux_onglets_a_la_fois_ne_remboursent_qu_une_fois(client, stripe, emails, abonne):
    stripe.remboursements_attendus = 2
    reponses = deux_a_la_fois(client, abonne)
    assert [(r.status_code, r.json().get("status"), r.json().get("refunded")) for r in reponses] == [(200, "done", 4800)] * 2
    assert len(stripe.cles_remboursements) >= 2 and len(set(stripe.cles_remboursements)) == 1 and stripe.cles_remboursements[0]
    assert [int(r["amount"]) for r in stripe.remboursements] == [4800]
    assert not [e for e in emails if e["to"] == "support@veilix.fr"]
    assert supprimer(client, abonne) == 204


@pytest.mark.parametrize("motif", ["idempotency_key_in_use", "lock_timeout"])
def test_un_remboursement_occupe_un_instant_est_repris_avec_la_meme_reference(client, stripe, emails, abonne, monkeypatch, motif):
    monkeypatch.setattr(billing_service, "REFUND_IN_PROGRESS_WAITS", (0, 0))
    stripe.remboursement_bloque, stripe.essais_bloques = motif, 2
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "done"
    assert len(stripe.cles_remboursements) == 3 and len(set(stripe.cles_remboursements)) == 1 and len(stripe.remboursements) == 1


def test_un_remboursement_bloque_trop_longtemps_passe_au_support(client, stripe, emails, abonne, monkeypatch):
    monkeypatch.setattr(billing_service, "REFUND_IN_PROGRESS_WAITS", (0, 0))
    stripe.remboursement_bloque = "idempotency_key_in_use"
    assert client.post("/billing/retractation", headers=entetes(abonne), json=DECLARATION).json()["status"] == "received"
    assert len(stripe.cles_remboursements) == 3 and stripe.remboursements == []
    assert len([e for e in emails if e["to"] == "support@veilix.fr"]) == 1


def test_les_demandes_de_suppression_sont_limitees_par_adresse(client, stripe, abonne):
    assert [client.delete("/key/me", headers={"X-Veilix-Key-Id": "f" * 64}).status_code for _ in range(11)] == [401] * 10 + [429]
    assert supprimer(client, abonne) == 429
    assert client.get("/key/me", headers=entetes(abonne)).status_code != 401
