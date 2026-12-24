import time
from datetime import timedelta

import pytest

from app.core import config
from app.core.keys import stored_key_id
from app.models.key import Key
from app.services import beta_service, billing_service, pack_service, plan_change_service, withdrawal_service
from tests.conftest import entetes, nouvelle_cle
from tests.outils_paiement import PRIX, abonner, compte_de, envoyer_evenement, inscrire_sans_code, resilier

JOUR = 86400
DECLARATION = {"name": "Camille Martin", "email": "camille@example.com"}


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


@pytest.fixture
def pro(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1")
    stripe.avoir = 1805
    return cle


@pytest.fixture
def pack(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", offre="pack")
    assert compte_de(db, cle).plan == "pack"
    return cle


def lire(client, cle):
    reponse = client.get("/billing/changement", headers=entetes(cle))
    assert reponse.status_code == 200, reponse.text
    return reponse.json()


def changer(client, cle, vers, montant=0):
    return client.post("/billing/changement", headers=entetes(cle), json={"target": vers, "amount": montant})


def modifications(stripe):
    return [donnees for methode, chemin, donnees in stripe.appels if methode == "POST" and chemin.startswith("subscriptions/") and "items[0][price]" in donnees]


def signaler(client, db, cle):
    compte = compte_de(db, cle)
    objet = {"id": compte.stripe_subscription_id, "customer": compte.stripe_customer_id, "metadata": {"veilix_key": str(compte.id)}}
    return envoyer_evenement(client, "customer.subscription.updated", objet).json()


def remplir_le_pack(db, depart=1):
    db.add_all([Key(key_id=stored_key_id(nouvelle_cle()), plan="pack", status="active", founder_number=numero) for numero in range(depart, pack_service.PACK_TOTAL + 1)])
    db.commit()


def test_le_devis_deduit_ce_qui_est_deja_paye(client, stripe, pro):
    etat = lire(client, pro)
    assert (etat["current"], etat["target"], etat["blocked"], etat["scheduled"]) == ("pro-mensuel", "pack", None, False)
    assert (etat["price"], etat["credit"], etat["due"], etat["currency"]) == (4900, 1805, 3095, "eur")
    assert etat["ends_trial"] is False and etat["resumes"] is False
    assert etat["next_charge_on"] is not None


def test_passer_au_pack_preleve_le_reste_et_donne_une_place(client, db, stripe, pro):
    reponse = changer(client, pro, "pack", 3095)
    assert reponse.status_code == 200, reponse.text
    assert reponse.json()["status"] == "done"
    compte = compte_de(db, pro)
    assert (compte.plan, compte.founder_number, compte.status) == ("pack", 1, "active")
    [demande] = modifications(stripe)
    assert demande["payment_behavior"] == "pending_if_incomplete"
    assert demande["proration_behavior"] == "always_invoice"
    assert demande["billing_cycle_anchor[type]"] == "now"
    assert demande["cancel_at_period_end"] == "false"


def test_un_second_clic_ne_preleve_pas_deux_fois(client, db, stripe, pro):
    changer(client, pro, "pack", 3095)
    assert changer(client, pro, "pack", 3095).json()["status"] == "done"
    assert len(modifications(stripe)) == 1


def test_un_montant_different_de_celui_affiche_n_est_jamais_preleve(client, db, stripe, pro):
    reponse = changer(client, pro, "pack", 3094)
    assert (reponse.status_code, reponse.json()["detail"]) == (409, "AMOUNT_CHANGED")
    assert modifications(stripe) == [] and compte_de(db, pro).plan == "pro"


def test_une_carte_refusee_laisse_l_offre_pro_intacte(client, db, stripe, pro):
    stripe.banque = "refuse"
    assert changer(client, pro, "pack", 3095).json()["status"] == "refused"
    signaler(client, db, pro)
    compte = compte_de(db, pro)
    assert (compte.plan, compte.founder_number, compte.subscription_status, compte.status) == ("pro", None, "active", "active")
    assert "pending_update" not in stripe.abonnements["sub_1"]
    assert [f["status"] for f in stripe.factures.values() if f.get("billing_reason") == "subscription_update"] == ["void"]


def test_la_banque_peut_demander_une_verification(client, db, stripe, pro):
    stripe.banque = "verifie"
    corps = changer(client, pro, "pack", 3095).json()
    assert corps["status"] == "action"
    assert corps["client_secret"].endswith("_secret_test") and corps["publishable_key"]
    signaler(client, db, pro)
    assert compte_de(db, pro).plan == "pro"
    stripe.appliquer_passage("sub_1")
    signaler(client, db, pro)
    assert compte_de(db, pro).plan == "pack"
    assert lire(client, pro)["current"] == "pack"


def test_pendant_l_essai_le_pack_est_paye_tout_de_suite(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", statut="trialing")
    etat = lire(client, cle)
    assert (etat["due"], etat["credit"], etat["ends_trial"]) == (4900, 0, True)
    assert changer(client, cle, "pack", 4900).json()["status"] == "done"
    [demande] = modifications(stripe)
    assert demande["trial_end"] == "now" and "billing_cycle_anchor[type]" not in demande
    assert compte_de(db, cle).plan == "pack"


def test_un_testeur_garde_sa_periode_offerte(client, db, stripe, emails):
    cle = inscrire_sans_code(client)
    abonner(client, db, stripe, cle, "sub_1", statut="trialing")
    compte = compte_de(db, cle)
    compte.founder_number = 7
    db.commit()
    etat = lire(client, cle)
    assert (etat["due"], etat["credit"], etat["ends_trial"], etat["seat"]) == (0, 0, False, 7)
    assert changer(client, cle, "pack", 0).json()["status"] == "done"
    [demande] = modifications(stripe)
    assert "trial_end" not in demande and "billing_cycle_anchor[type]" not in demande
    assert stripe.abonnements["sub_1"]["status"] == "trialing"
    assert (compte_de(db, cle).plan, compte_de(db, cle).founder_number) == ("pack", 7)


def test_le_pack_epuise_est_refuse_avant_tout_paiement(client, db, stripe, pro):
    remplir_le_pack(db)
    assert lire(client, pro)["blocked"] == "sold_out"
    for montant in (0, 3095):
        refus = changer(client, pro, "pack", montant)
        assert (refus.status_code, refus.json()["detail"]) == (409, plan_change_service.REFUSALS["sold_out"])
    assert modifications(stripe) == []


def test_un_paiement_en_retard_se_regle_d_abord(client, db, stripe, pro):
    stripe.abonnements["sub_1"]["status"] = "past_due"
    assert lire(client, pro)["blocked"] == "settle"
    for montant in (0, 3095):
        refus = changer(client, pro, "pack", montant)
        assert (refus.status_code, refus.json()["detail"]) == (409, plan_change_service.REFUSALS["settle"])
    assert modifications(stripe) == []


def test_une_resiliation_prevue_est_annoncee_puis_levee(client, stripe, pro):
    stripe.abonnements["sub_1"]["cancel_at_period_end"] = True
    assert lire(client, pro)["resumes"] is True
    changer(client, pro, "pack", 3095)
    assert stripe.abonnements["sub_1"]["cancel_at_period_end"] is False


def test_sans_abonnement_il_n_y_a_rien_a_changer(client, stripe):
    cle = inscrire_sans_code(client)
    etat = lire(client, cle)
    assert etat["current"] is None and etat["target"] is None
    assert changer(client, cle, "pack", 4900).status_code == 409


def test_le_retour_au_pro_attend_la_fin_de_la_periode_payee(client, db, stripe, pack):
    fin = stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"]
    etat = lire(client, pack)
    assert (etat["current"], etat["target"], etat["due"], etat["price"]) == ("pack", "pro-annuel", 0, 3600)
    assert changer(client, pack, "pro-annuel").json()["status"] == "done"
    [demande] = modifications(stripe)
    assert demande["items[0][price]"] == PRIX["pro_annuel"] and demande["proration_behavior"] == "none"
    assert demande["metadata[veilix_pack_until]"] == str(fin)
    signaler(client, db, pack)
    compte = compte_de(db, pack)
    assert (compte.plan, compte.founder_number) == ("pack", 1)
    suite = lire(client, pack)
    assert (suite["current"], suite["target"], suite["scheduled"]) == ("pack", "pro-annuel", True)
    assert suite["effective_on"] == etat["effective_on"]


def test_a_l_echeance_les_avantages_du_pack_partent_et_la_place_reste(client, db, stripe, pack):
    avant = pack_service.availability(db)
    changer(client, pack, "pro-annuel")
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    compte = compte_de(db, pack)
    assert (compte.plan, compte.founder_number, compte.status) == ("pro", 1, "active")
    assert pack_service.availability(db) == avant
    assert lire(client, pack)["current"] == "pro-annuel"


def test_le_client_suivant_ne_prend_pas_la_place_gardee(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    autre = inscrire_sans_code(client, contact="autre@example.com")
    abonner(client, db, stripe, autre, "sub_2", offre="pack")
    assert compte_de(db, autre).founder_number == 2


def test_revenir_au_pack_rend_la_meme_place_meme_quand_il_est_epuise(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    remplir_le_pack(db, depart=2)
    stripe.avoir = 3600
    etat = lire(client, pack)
    assert (etat["blocked"], etat["seat"], etat["due"]) == (None, 1, 1300)
    assert changer(client, pack, "pack", 1300).json()["status"] == "done"
    assert (compte_de(db, pack).plan, compte_de(db, pack).founder_number) == ("pack", 1)
    assert pack_service.availability(db)["taken"] == pack_service.PACK_TOTAL


def test_le_retour_au_pro_s_annule_sans_rien_payer(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    assert changer(client, pack, "pack").json()["status"] == "done"
    derniere = modifications(stripe)[-1]
    assert (derniere["items[0][price]"], derniere["proration_behavior"], derniere["metadata[veilix_pack_until]"]) == (PRIX["pack"], "none", "")
    etat = lire(client, pack)
    assert (etat["current"], etat["scheduled"]) == ("pack", False)
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    assert compte_de(db, pack).plan == "pack"


def test_apres_l_echeance_reprendre_le_pack_se_paie(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    stripe.avoir = 3000
    assert changer(client, pack, "pack", 0).status_code == 409
    assert compte_de(db, pack).plan == "pro"


def test_resilier_un_pro_venu_du_pack_rend_la_place(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    compte = compte_de(db, pack)
    resilier(client, stripe, "sub_1", compte.id, compte.stripe_customer_id)
    assert compte_de(db, pack).founder_number is None


def test_une_offre_inconnue_est_refusee(client, stripe, pro):
    assert changer(client, pro, "pro-mensuel").status_code == 422


def vieillir(stripe, jours):
    debut = int(time.time()) - jours * JOUR
    stripe.abonnements["sub_1"].update(created=debut, start_date=debut)
    stripe.factures["in_auto_sub_1"].update(created=debut, amount_paid=3600)


def test_le_delai_de_retractation_repart_au_passage(client, stripe, pro):
    vieillir(stripe, 180)
    assert client.get("/billing/retractation", headers=entetes(pro)).json()["reason"] == "expired"
    changer(client, pro, "pack", 3095)
    etat = client.get("/billing/retractation", headers=entetes(pro)).json()
    assert (etat["eligible"], etat["offer"], etat["refundable"]) == (True, "pack", 4900)
    aujourd_hui = withdrawal_service.paris(beta_service.now_utc()).date()
    assert etat["last_day"] == withdrawal_service.last_day(aujourd_hui).isoformat()


def test_se_retracter_apres_le_passage_rend_le_prix_du_pack(client, db, stripe, emails, pro):
    vieillir(stripe, 180)
    changer(client, pro, "pack", 3095)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert (corps["status"], corps["refunded"]) == ("done", 4900)
    assert sorted(int(r["amount"]) for r in stripe.remboursements) == [1805, 3095]
    assert compte_de(db, pro).founder_number is None


def test_un_passage_dans_les_premiers_jours_rembourse_tout_ce_qui_est_paye(client, stripe, emails, pro):
    vieillir(stripe, 3)
    changer(client, pro, "pack", 3095)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert corps["refunded"] == 3600 + 3095


def test_la_derniere_place_prise_pendant_le_paiement_rembourse_aussi_l_avoir(client, db, stripe, emails, pro):
    vieillir(stripe, 180)
    stripe.banque = "verifie"
    changer(client, pro, "pack", 3095)
    remplir_le_pack(db)
    stripe.appliquer_passage("sub_1")
    signaler(client, db, pro)
    assert sorted(int(r["amount"]) for r in stripe.remboursements) == [1805, 3095]
    signaler(client, db, pro)
    assert len(stripe.remboursements) == 2


def test_la_retractation_d_un_pack_au_retour_programme_parle_bien_du_pack(client, stripe, pack):
    maintenant = int(time.time())
    stripe.abonnements["sub_1"].update(created=maintenant, start_date=maintenant)
    changer(client, pack, "pro-annuel")
    etat = client.get("/billing/retractation", headers=entetes(pack)).json()
    assert (etat["eligible"], etat["offer"]) == (True, "pack")


def test_les_avantages_du_pack_s_arretent_au_retour_au_pro(client, db, stripe, pack):
    changer(client, pack, "pro-annuel")
    signaler(client, db, pack)
    jeton = client.post("/api-tokens", headers=entetes(pack), json={"name": "Script"})
    assert jeton.status_code == 200, jeton.text
    stripe.renouveler("sub_1")
    signaler(client, db, pack)
    assert client.post("/api-tokens", headers=entetes(pack), json={"name": "Autre"}).json()["detail"] == "PACK_REQUIRED"
    offre = client.get("/key/me", headers=entetes(pack)).json()
    assert (offre["plan"], offre["alias_quota"], offre["destination_limit"]) == ("pro", 100, 3)


def test_une_panne_de_stripe_ne_change_rien(client, db, stripe, pro):
    stripe.pannes.add("POST subscriptions")
    assert changer(client, pro, "pack", 3095).status_code == 502
    assert compte_de(db, pro).plan == "pro"


def test_les_anciennes_factures_ne_sont_pas_remboursees_apres_un_passage(client, stripe, emails, pro):
    vieillir(stripe, 180)
    ancienne = stripe.facture_payee("sub_1", montant=3600, intention="pi_ancien")
    stripe.factures[ancienne].update(created=int(time.time()) - 400 * JOUR)
    changer(client, pro, "pack", 3095)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert corps["refunded"] == 4900
    assert "pi_ancien" not in {r["payment_intent"] for r in stripe.remboursements}


def test_une_resiliation_faite_chez_stripe_ne_fausse_pas_le_montant(client, stripe, pro):
    stripe.abonnements["sub_1"]["cancel_at"] = int(time.time()) + 100 * JOUR
    etat = lire(client, pro)
    assert (etat["due"], etat["resumes"]) == (3095, True)
    assert changer(client, pro, "pack", 3095).json()["status"] == "done"
    assert stripe.abonnements["sub_1"]["cancel_at"] is None


def test_un_renouvellement_impaye_n_est_jamais_rembourse(client, stripe, emails, pro):
    vieillir(stripe, 400)
    renouvellement = stripe.facture_payee("sub_1", montant=3600, intention="pi_impaye")
    stripe.factures[renouvellement].update(status="open", amount_paid=0, created=int(time.time()) - JOUR)
    stripe.avoir = 3600
    changer(client, pro, "pack", 1300)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert corps["refunded"] == 1300


def test_un_geste_commercial_anterieur_ne_reduit_pas_le_remboursement(client, stripe, emails, pro):
    vieillir(stripe, 180)
    stripe.remboursements.append({"id": "re_geste", "status": "succeeded", "payment_intent": "pi_auto_sub_1", "amount": 1000, "created": int(time.time()) - 30 * JOUR})
    changer(client, pro, "pack", 3095)
    assert client.get("/billing/retractation", headers=entetes(pro)).json()["refundable"] == 4900
    assert client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()["refunded"] == 4900


def test_la_derniere_place_partie_pendant_le_paiement_est_dite_au_client(client, db, stripe, emails, pro, monkeypatch):
    vieillir(stripe, 180)
    appliquer = stripe.appliquer_passage

    def complet(identifiant):
        remplir_le_pack(db)
        appliquer(identifiant)

    monkeypatch.setattr(stripe, "appliquer_passage", complet)
    assert changer(client, pro, "pack", 3095).json()["status"] == "sold_out"
    assert sum(int(r["amount"]) for r in stripe.remboursements) == 4900
    assert lire(client, pro)["current"] is None


def test_un_message_stripe_en_retard_ne_prive_pas_du_pack(client, db, stripe, pro):
    stripe.banque = "verifie"
    changer(client, pro, "pack", 3095)
    stripe.appliquer_passage("sub_1")
    assert compte_de(db, pro).plan == "pro"
    changer(client, pro, "pro-annuel")
    signaler(client, db, pro)
    compte = compte_de(db, pro)
    assert (compte.plan, compte.founder_number) == ("pack", 1)


def test_apres_la_banque_l_ecran_et_le_compte_disent_la_meme_chose(client, db, stripe, pro):
    stripe.banque = "verifie"
    changer(client, pro, "pack", 3095)
    stripe.appliquer_passage("sub_1")
    etat = lire(client, pro)
    assert (etat["current"], etat["seat"]) == ("pack", 1)
    assert compte_de(db, pro).plan == "pack"


def test_apres_la_banque_une_derniere_place_partie_n_est_pas_annoncee_comme_un_succes(client, db, stripe, emails, pro):
    vieillir(stripe, 180)
    stripe.banque = "verifie"
    changer(client, pro, "pack", 3095)
    remplir_le_pack(db)
    stripe.appliquer_passage("sub_1")
    assert lire(client, pro)["current"] is None
    assert sum(int(r["amount"]) for r in stripe.remboursements) == 4900


def test_un_compte_suspendu_ne_peut_ni_voir_ni_changer_son_offre(client, db, stripe, pro):
    compte_de(db, pro).status = "suspended"
    db.commit()
    assert client.get("/billing/changement", headers=entetes(pro)).status_code == 403
    assert changer(client, pro, "pack", 3095).status_code == 403
    assert modifications(stripe) == []


def test_un_abonnement_impaye_ou_sans_place_ne_peut_pas_monter_en_gamme(client, stripe, pro):
    stripe.abonnements["sub_1"]["status"] = "unpaid"
    assert changer(client, pro, "pack", 3095).status_code == 409
    assert modifications(stripe) == []


@pytest.mark.parametrize("methode, limite", [("get", 60), ("post", 20)])
def test_les_changements_d_offre_sont_limites_par_adresse(client, stripe, pro, methode, limite):
    demande = {"json": {"target": "inconnue", "amount": 0}} if methode == "post" else {}
    statuts = [getattr(client, methode)("/billing/changement", headers=entetes(pro), **demande).status_code for _ in range(limite + 1)]
    assert 429 not in statuts[:-1]
    assert statuts[-1] == 429


def test_deux_demandes_en_meme_temps_attendent_leur_tour(client, db, stripe, pro, monkeypatch):
    compte = compte_de(db, pro)
    monkeypatch.setattr(billing_service, "CHECKOUT_WAIT_SECONDS", 0.05)
    verrou = billing_service._CHECKOUT_LOCKS[compte.id % billing_service.CHECKOUT_LOCKS]
    with verrou:
        assert changer(client, pro, "pack", 3095).status_code == 502
        assert modifications(stripe) == []
    assert changer(client, pro, "pack", 3095).json()["status"] == "done"


def test_une_demande_repetee_porte_la_meme_cle_chez_stripe(client, stripe, pro, monkeypatch):
    monkeypatch.setattr(plan_change_service.time, "time", lambda: 1_800_000_010.0)
    stripe.banque = "refuse"
    changer(client, pro, "pack", 3095)
    abonnement = stripe.abonnements["sub_1"]
    abonnement["latest_invoice"] = "in_auto_sub_1"
    changer(client, pro, "pack", 3095)
    premiere, seconde = stripe.cles_modifications
    assert premiere == seconde and premiere.startswith("veilix-pack-sub_1-in_auto_sub_1-3095-")
    monkeypatch.setattr(plan_change_service.time, "time", lambda: 1_800_000_100.0)
    abonnement["latest_invoice"] = "in_auto_sub_1"
    changer(client, pro, "pack", 3095)
    assert stripe.cles_modifications[-1] != premiere


def test_la_marque_du_pack_ne_donne_rien_sans_place_attribuee(client, db, stripe, pro):
    fin = stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"]
    stripe.abonnements["sub_1"]["metadata"]["veilix_pack_until"] = str(fin)
    signaler(client, db, pro)
    assert (compte_de(db, pro).plan, compte_de(db, pro).founder_number) == ("pro", None)
    marque = {"metadata": {"veilix_pack_until": str(fin)}, "items": {"data": [{"price": {"id": PRIX["pro_mensuel"]}, "current_period_end": fin}]}}
    assert billing_service.pack_kept_until(marque)
    assert billing_service._plan_of(compte_de(db, pro), marque) == "pro"


def test_une_facture_payee_apres_le_passage_est_aussi_rendue(client, stripe, emails, pro):
    vieillir(stripe, 180)
    changer(client, pro, "pack", 3095)
    tardive = stripe.facture_payee("sub_1", montant=700, intention="pi_tardif")
    stripe.factures[tardive].update(created=int(time.time()) + 60)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert corps["refunded"] == 4900 + 700
    assert {"pi_tardif": 700}.items() <= {r["payment_intent"]: int(r["amount"]) for r in stripe.remboursements}.items()


def test_un_remboursement_anterieur_n_est_jamais_rendu_deux_fois(client, stripe, emails, pro):
    vieillir(stripe, 180)
    stripe.remboursements.append({"id": "re_geste", "status": "succeeded", "payment_intent": "pi_auto_sub_1", "amount": 3000, "created": int(time.time()) - 30 * JOUR})
    changer(client, pro, "pack", 3095)
    corps = client.post("/billing/retractation", headers=entetes(pro), json=DECLARATION).json()
    assert corps["refunded"] == 3095 + 600
    assert [int(r["amount"]) for r in stripe.remboursements if r["payment_intent"] == "pi_auto_sub_1"] == [3000, 600]


def test_l_avoir_est_rendu_facture_par_facture(stripe):
    lignes = [
        {"amount": -300, "parent": {"subscription_item_details": {"proration_details": {"credited_items": {"invoice": "in_a"}}}}},
        {"amount": -200, "parent": {"subscription_item_details": {"proration_details": {"credited_items": {"invoice": "in_b"}}}}},
        {"amount": 4900, "pricing": {"price_details": {"price": PRIX["pack"]}}},
    ]
    passage = {"id": "in_p", "created": 300, "amount_paid": 4400, "lines": {"data": lignes}}
    factures = [{"id": "in_a", "created": 100, "amount_paid": 3600}, {"id": "in_b", "created": 200, "amount_paid": 450}, {"id": "in_c", "created": 50, "amount_paid": 450}, passage]
    dus = {facture["id"]: montant for facture, montant in billing_service.upgrade_dues(factures, passage)}
    assert dus == {"in_p": 4400, "in_a": 300, "in_b": 200}


def test_un_avoir_sans_origine_est_reparti_en_remontant_les_factures(stripe):
    passage = {"id": "in_p", "created": 300, "amount_paid": 4300, "lines": {"data": [{"amount": -600}, {"amount": 4900}]}}
    factures = [{"id": "in_a", "created": 100, "amount_paid": 450}, {"id": "in_b", "created": 200, "amount_paid": 450}, {"id": "in_c", "created": 50, "amount_paid": 450}, passage]
    dus = {facture["id"]: montant for facture, montant in billing_service.upgrade_dues(factures, passage)}
    assert dus == {"in_p": 4300, "in_b": 450, "in_a": 150}
