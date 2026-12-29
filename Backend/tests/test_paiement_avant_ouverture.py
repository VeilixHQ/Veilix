import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import nullcontext
from datetime import timedelta

import pytest

from app.core import config, limiter
from app.db.session import SessionLocal
from app.models.billing_notice import BillingNotice
from app.models.key import Key
from app.routes import billing as billing_routes
from app.services import beta_service, billing_service, billing_watch_service, cancellation_service, contract_service, launch_service, pack_service, withdrawal_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, abonner, changer_statut, compte_de, envoyer_evenement, inscrire_sans_code, place_prise, resilier, signer

DECLARATION = {"name": "Camille Martin", "email": "camille@example.com"}
DEMANDE = {**DECLARATION, "payment_email": "camille@example.com", "offer": "pro-annuel", "subscribed_on": "2027-01-10"}
IDENTITE = {"LEGAL_NAME": "Camille Exemple", "LEGAL_ADDRESS": "1 rue de Test, 75000 Paris", "LEGAL_PHONE": "+33 1 00 00 00 00", "LEGAL_SIRET": "12345678900011", "LEGAL_RCS_CITY": "Paris"}
LIEN = re.compile(r"/resiliation#t=(sub_[A-Za-z0-9_]+)")
JOUR = 86400


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(limiter, "CLIENT_IP_HEADER", "X-Real-IP")
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


@pytest.fixture
def identite(monkeypatch):
    for nom, valeur in IDENTITE.items():
        monkeypatch.setattr(config, nom, valeur)


def maintenant():
    return billing_service._now()


def client_abonne(client, db, stripe, abonnement, offre="pro", statut="active", contact=None, adresse=None):
    cle = inscrire_sans_code(client, contact=contact or f"{abonnement}@example.com")
    identifiant, client_stripe = abonner(client, db, stripe, cle, abonnement, offre, statut=statut)
    stripe.abonnements[abonnement]["created"] = stripe.abonnements[abonnement]["start_date"] = int(time.time()) - JOUR
    if adresse:
        stripe.adresses[client_stripe] = adresse
    return cle, identifiant, client_stripe


def se_retracter(client, cle):
    return client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).json()


def payer(client, cle, offre="pro"):
    return client.post("/billing/checkout", headers=entetes(cle), json={"plan": offre, "interval": "yearly"})


def encombrer(stripe, adresse, nombre):
    stripe.adresses = {**{f"cus_autre_{n}": adresse for n in range(nombre)}, **stripe.adresses}


def recus(emails, debut):
    return [message for message in emails if message["subject"].startswith(debut)]


@pytest.mark.parametrize("manquant", IDENTITE)
def test_en_production_rien_ne_se_vend_sans_l_identite_complete_du_vendeur(client, stripe, identite, monkeypatch, manquant):
    cle = inscrire_sans_code(client)
    monkeypatch.setattr(config, "APP_ENV", "production")
    monkeypatch.setattr(config, manquant, "")
    assert client.get("/billing/offres").json()["open"] is False
    assert client.get("/billing/status", headers=entetes(cle)).json()["open"] is False
    assert payer(client, cle).status_code == 503 and stripe.sessions == {}
    assert launch_service.signup_open(beta_service.now_utc()) is False
    assert billing_service.payment_due(beta_service.now_utc()) is False


def test_en_production_la_vente_s_ouvre_avec_l_identite_complete(client, stripe, identite, monkeypatch):
    cle = inscrire_sans_code(client)
    monkeypatch.setattr(config, "APP_ENV", "production")
    assert client.get("/billing/offres").json()["open"] is True
    assert client.get("/billing/status", headers=entetes(cle)).json()["open"] is True
    assert payer(client, cle).status_code == 200


def test_sans_identite_un_client_garde_sa_retractation_mais_ne_change_pas_pour_le_pack(client, db, stripe, monkeypatch):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    monkeypatch.setattr(config, "APP_ENV", "production")
    du = client.get("/billing/changement", headers=entetes(cle)).json()["due"]
    assert client.post("/billing/changement", headers=entetes(cle), json={"target": "pack", "amount": du}).status_code == 503
    assert se_retracter(client, cle)["status"] == "done"


@pytest.mark.parametrize("autres", [25, 130])
def test_des_clients_crees_avec_la_meme_adresse_ne_cachent_pas_le_contrat(client, db, stripe, emails, autres):
    client_abonne(client, db, stripe, "sub_1", adresse="victime@example.com")
    encombrer(stripe, "victime@example.com", autres)
    emails.clear()
    client.post("/billing/resiliation/demande", json={"name": "Camille Martin", "payment_email": "victime@example.com", "reference": ""})
    [message] = emails
    assert message["to"] == "victime@example.com" and set(LIEN.findall(message["text"])) == {"sub_1"}


def test_des_clients_crees_avec_la_meme_adresse_ne_bloquent_pas_le_remboursement(client, db, stripe):
    cle, *_ = client_abonne(client, db, stripe, "sub_1", adresse="victime@example.com")
    encombrer(stripe, "victime@example.com", 25)
    corps = se_retracter(client, cle)
    assert (corps["status"], corps["refunded"]) == ("done", 4800)


def test_une_adresse_encombree_ne_cache_pas_une_retractation_precedente(client, db, stripe):
    premiere, *_ = client_abonne(client, db, stripe, "sub_1", adresse="camille@example.com")
    assert se_retracter(client, premiere)["status"] == "done"
    seconde, *_ = client_abonne(client, db, stripe, "sub_2", adresse="camille@example.com")
    encombrer(stripe, "camille@example.com", 25)
    assert se_retracter(client, seconde)["status"] == "received" and len(stripe.remboursements) == 1


def test_une_marque_presque_identique_ne_compte_pas(client, db, stripe, monkeypatch):
    cle, *_ = client_abonne(client, db, stripe, "sub_1", adresse="camille@example.com")
    marque = billing_service._mailbox_mark("camille@example.com")
    intrus = {"id": "sub_autre", "metadata": {billing_service.MAILBOX_MARK: marque.upper()}}
    chercher = billing_service._search
    monkeypatch.setattr(billing_service, "_search", lambda chemin, *a, **k: [intrus] if chemin == "subscriptions/search" else chercher(chemin, *a, **k))
    assert se_retracter(client, cle)["status"] == "done"


def test_une_variante_de_boite_est_reconnue_avant_que_la_recherche_de_stripe_soit_a_jour(client, db, stripe, monkeypatch):
    premiere, *_ = client_abonne(client, db, stripe, "sub_1", adresse="camille.martin@gmail.com")
    seconde, *_ = client_abonne(client, db, stripe, "sub_2", adresse="camillemartin@gmail.com")
    chercher = billing_service._search
    monkeypatch.setattr(billing_service, "_search", lambda chemin, *a, **k: [] if chemin == "subscriptions/search" else chercher(chemin, *a, **k))
    assert [se_retracter(client, cle)["status"] for cle in (premiere, seconde)] == ["done", "received"]


def test_deux_retractations_liees_au_meme_instant_ne_remboursent_qu_une_fois(client, db, stripe, monkeypatch):
    comptes = [client_abonne(client, db, stripe, nom, adresse="camille@example.com")[1] for nom in ("sub_1", "sub_2")]
    db.commit()
    rendez_vous = threading.Barrier(2)
    verifier = billing_service.withdrawn_before

    def verifier_ensemble(*args):
        deja = verifier(*args)
        try:
            rendez_vous.wait(0.5)
        except threading.BrokenBarrierError:
            pass
        return deja

    monkeypatch.setattr(billing_service, "withdrawn_before", verifier_ensemble)
    issues = []

    def retracter(identifiant):
        with SessionLocal() as session:
            issues.append(withdrawal_service.withdraw(session, session.get(Key, identifiant), "Camille Martin", "camille@example.com")["status"])

    fils = [threading.Thread(target=retracter, args=(identifiant,)) for identifiant in comptes]
    for fil in fils:
        fil.start()
    for fil in fils:
        fil.join(10)
    assert sorted(issues) == ["done", "received"] and len(stripe.remboursements) == 1


def test_une_retractation_recente_reste_connue_apres_un_redemarrage(client, db, stripe, monkeypatch):
    (premiere, _, client_1), (seconde, _, client_2) = (client_abonne(client, db, stripe, nom, adresse="camille@example.com") for nom in ("sub_1", "sub_2"))
    monkeypatch.setattr(billing_service, "_search", lambda *a, **k: [])
    assert se_retracter(client, premiere)["status"] == "done"
    monkeypatch.setattr(billing_service, "_RECENT_WITHDRAWALS", {}, raising=False)
    assert [billing_service.withdrawn_before(client_1, "sub_1"), billing_service.withdrawn_before(client_2, "sub_2")] == [False, True]
    assert se_retracter(client, seconde)["status"] == "received" and len(stripe.remboursements) == 1


def test_deux_serveurs_ne_remboursent_pas_deux_fois_la_meme_boite(client, db, stripe, monkeypatch):
    clients = [client_abonne(client, db, stripe, nom, adresse="camille@example.com")[2] for nom in ("sub_1", "sub_2")]
    db.commit()
    rendez_vous = threading.Barrier(2)
    monkeypatch.setattr(billing_service, "_held", lambda verrou: nullcontext())
    monkeypatch.setattr(billing_service, "withdrawn_before", lambda *_: rendez_vous.wait(5) < 0)
    with ThreadPoolExecutor(2) as fils:
        accords = list(fils.map(billing_service.claim_withdrawal, clients, ("sub_1", "sub_2")))
    assert sorted(accords) == [False, True]


def test_une_verification_qui_attend_trop_passe_au_support(client, db, stripe, monkeypatch):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    monkeypatch.setattr(billing_service, "CHECKOUT_WAIT_SECONDS", 0.05)
    with billing_service.WITHDRAWAL_TURN:
        assert se_retracter(client, cle)["status"] == "received"
    assert stripe.remboursements == [] and stripe.abonnements["sub_1"]["status"] == "canceled"


def test_la_fin_d_essai_annonce_l_offre_qui_sera_prelevee(client, db, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1", offre="pack", statut="trialing")
    db.query(Key).filter(Key.id == identifiant).update({Key.founder_number: 80})
    db.commit()
    fin = int(time.time()) + 5 * JOUR
    abonnement = stripe.abonnements["sub_1"]
    abonnement["metadata"] = {billing_service.PACK_UNTIL_MARK: str(fin)}
    abonnement["items"]["data"][0].update(price={"id": PRIX["pro_annuel"]}, current_period_end=fin)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "trialing")
    emails.clear()
    beta_service.tick(db, maintenant())
    contract_service.send_notices(db, maintenant())
    [message] = recus(emails, "Votre essai se termine le")
    texte = message["text"].replace("\u00a0", " ")
    assert "Pro annuel" in texte and "36,00 €" in texte
    assert "Pack" not in texte and "49,00" not in texte


@pytest.mark.parametrize("horodatage", ["1" * 400, "9" * 13, str(int(time.time()) + 3600)])
def test_un_horodatage_impossible_ou_futur_est_refuse(client, stripe, horodatage):
    corps = b'{"type": "invoice.paid"}'
    signature = signer(corps).partition(",v1=")[2]
    assert client.post("/billing/webhook", content=corps, headers={"Stripe-Signature": f"t={horodatage},v1={signature}"}).status_code == 400


def test_un_message_signe_pour_plus_tard_est_refuse(client, stripe):
    assert envoyer_evenement(client, "invoice.paid", {}, horodatage=int(time.time()) + 3600).status_code == 400


def test_sans_secret_aucun_message_n_est_accepte(client, stripe, monkeypatch):
    monkeypatch.setattr(config, "STRIPE_WEBHOOK_SECRET", "")
    assert envoyer_evenement(client, "invoice.paid", {}, secret="").status_code == 503


def test_un_client_inconnu_de_stripe_n_empeche_pas_de_supprimer_son_compte(client, db, stripe):
    cle, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements.clear()
    stripe.clients_inconnus.add(client_stripe)
    reponse = client.delete("/key/me", headers=entetes(cle))
    assert reponse.status_code < 300, reponse.text
    db.expire_all()
    assert db.get(Key, identifiant) is None


def test_un_compte_supprime_dans_le_delai_apprend_qu_il_peut_encore_se_retracter(client, db, stripe, emails):
    cle, *_ = client_abonne(client, db, stripe, "sub_1", contact="cliente@example.com")
    emails.clear()
    beta_service.delete_account(db, compte_de(db, cle))
    [message] = recus(emails, "Votre résiliation est enregistrée")
    assert "/retractation" in message["text"] and "/en/withdrawal" in message["text"]


@pytest.mark.parametrize("statut, age", [("trialing", 1), ("active", 40)])
def test_hors_delai_ou_sans_paiement_la_suppression_ne_parle_pas_de_retractation(client, db, stripe, emails, statut, age):
    cle, *_ = client_abonne(client, db, stripe, "sub_1", statut=statut)
    stripe.abonnements["sub_1"]["start_date"] = int(time.time()) - age * JOUR
    emails.clear()
    beta_service.delete_account(db, compte_de(db, cle))
    [message] = recus(emails, "Votre résiliation est enregistrée")
    assert "/retractation" not in message["text"]


@pytest.fixture
def pack_refuse(client, db, stripe):
    cle = inscrire_sans_code(client)
    assert payer(client, cle, "pack").status_code == 200
    compte = compte_de(db, cle)
    stripe.abonnement("sub_refuse", compte.stripe_customer_id, PRIX["pack"], statut="incomplete")
    objet = {"id": "sub_refuse", "customer": compte.stripe_customer_id, "metadata": {"veilix_key": str(compte.id)}}
    assert envoyer_evenement(client, "customer.subscription.created", objet).json() == {"status": "updated"}
    return cle, compte.stripe_customer_id


def test_apres_un_pack_refuse_par_la_banque_le_premier_pro_garde_son_essai(client, stripe, pack_refuse):
    cle, _ = pack_refuse
    assert payer(client, cle).status_code == 200
    assert stripe.derniere_session()["subscription_data[trial_period_days]"] == str(config.TRIAL_DAYS)


def test_un_pack_refuse_ne_redonne_pas_un_essai_deja_utilise(client, stripe, pack_refuse):
    cle, client_stripe = pack_refuse
    stripe.abonnement("sub_ancien", client_stripe, PRIX["pro_annuel"], statut="canceled")
    assert payer(client, cle).status_code == 200
    assert "subscription_data[trial_period_days]" not in stripe.derniere_session()


def annuel(client, db, stripe, jours, prix="pro_annuel"):
    cle, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["items"]["data"][0].update(price={"id": PRIX[prix]}, current_period_end=int(time.time()) + jours * JOUR)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    return cle, identifiant, client_stripe


def resilier_puis_reprendre(client, stripe, identifiant, client_stripe):
    abonnement = stripe.abonnements["sub_1"]
    fin = abonnement["items"]["data"][0]["current_period_end"]
    for valeurs in ({"cancel_at_period_end": True, "cancel_at": fin}, {"cancel_at_period_end": False, "cancel_at": None}):
        abonnement.update(valeurs)
        changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")


@pytest.mark.parametrize("jours, prix, attendu", [(20, "pro_annuel", 1), (20, "pro_mensuel", 0), (200, "pro_annuel", 0)])
def test_reprendre_un_annuel_juste_avant_l_echeance_envoie_le_rappel(client, db, stripe, emails, jours, prix, attendu):
    _, identifiant, client_stripe = annuel(client, db, stripe, jours, prix)
    contract_service.send_notices(db, maintenant())
    emails.clear()
    for _ in range(2):
        resilier_puis_reprendre(client, stripe, identifiant, client_stripe)
        contract_service.send_notices(db, maintenant())
    assert len(recus(emails, "Votre abonnement Veilix se renouvelle bientôt")) == attendu


def rappel_du_pack_deja_envoye(client, db, stripe, emails):
    comptes = annuel(client, db, stripe, 60, "pack")
    contract_service.note_renewals(db, maintenant())
    contract_service.send_notices(db, maintenant())
    assert len(recus(emails, "Votre abonnement Veilix se renouvelle bientôt")) == 1
    fin = int(time.time()) + 20 * JOUR
    db.query(BillingNotice).filter_by(kind=billing_service.RENEWAL_NOTICE).update({"reference": billing_service.renewal_reference("sub_1", billing_service._period_end({"items": {"data": [{"current_period_end": fin}]}})) + ":pack"})
    db.commit()
    stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"] = fin
    changer_statut(client, stripe, "sub_1", *comptes[1:], "active")
    emails.clear()
    return comptes


def test_reprendre_en_changeant_d_offre_envoie_le_rappel_au_nouveau_prix(client, db, stripe, emails):
    _, identifiant, client_stripe = rappel_du_pack_deja_envoye(client, db, stripe, emails)
    abonnement = stripe.abonnements["sub_1"]
    abonnement.update(cancel_at_period_end=True)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    contract_service.send_notices(db, maintenant())
    abonnement.update(cancel_at_period_end=False)
    abonnement["items"]["data"][0]["price"] = {"id": PRIX["pro_annuel"]}
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    contract_service.send_notices(db, maintenant())
    assert len(recus(emails, "Votre abonnement Veilix se renouvelle bientôt")) == 1


@pytest.mark.parametrize("chemin", ["lien de résiliation", "avis périmé"])
def test_une_reprise_dont_le_message_s_est_perdu_envoie_quand_meme_le_rappel(client, db, stripe, emails, chemin):
    _, identifiant, client_stripe = annuel(client, db, stripe, 20)
    contract_service.send_notices(db, maintenant())
    abonnement = stripe.abonnements["sub_1"]
    abonnement.update(cancel_at_period_end=True)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    if chemin == "lien de résiliation":
        contract_service.send_notices(db, maintenant())
    emails.clear()
    abonnement.update(cancel_at_period_end=False)
    if chemin == "lien de résiliation":
        billing_service.settle_resumed(db, "sub_1")
    for _ in range(3):
        contract_service.send_notices(db, maintenant())
    assert len(recus(emails, "Votre abonnement Veilix se renouvelle bientôt")) == 1


def test_une_recherche_en_retard_n_efface_pas_une_resiliation_recente(client, db, stripe, emails, monkeypatch):
    _, identifiant, client_stripe = annuel(client, db, stripe, 200)
    en_retard = billing_service.subscription("sub_1")
    stripe.abonnements["sub_1"].update(cancel_at_period_end=True)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    monkeypatch.setattr(billing_service, "running_subscriptions", lambda adresse: [en_retard])
    assert cancellation_service._send_links("sub_1@example.com")
    assert db.query(BillingNotice).filter_by(kind=billing_service.CANCELLATION_NOTICE).count() == 1


def test_l_attente_d_un_client_n_en_bloque_pas_un_autre(client, db, stripe, monkeypatch):
    cle = inscrire_sans_code(client)
    identifiant = compte_de(db, cle).id
    db.commit()
    monkeypatch.setattr(billing_service, "CHECKOUT_WAIT_SECONDS", 0.05)
    with place_prise(identifiant + 64), billing_service._turn(identifiant + 1):
        assert payer(client, cle).status_code == 200


def test_les_tours_termines_ne_s_accumulent_pas(client, stripe):
    payer(client, inscrire_sans_code(client))
    assert billing_service._TURNS == {}


def test_une_fin_d_abonnement_perdue_en_cours_de_periode_est_rattrapee(client, db, stripe):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    temoin, *_ = client_abonne(client, db, stripe, "sub_2")
    stripe.abonnements["sub_1"]["status"] = "canceled"
    stripe.evenements.append({"id": "evt_1", "type": "customer.subscription.deleted", "created": int(time.time()) - 3600, "data": {"object": {"id": "sub_1"}}})
    assert beta_service.tick(db)["subscriptions_ended"] == 1
    assert (compte_de(db, cle).subscription_status, compte_de(db, cle).status) == ("canceled", "pending_payment")
    assert compte_de(db, temoin).status == "active"
    stripe.appels.clear()
    assert billing_watch_service.catch_ended(db, maintenant()) == 0 and stripe.appels == []


def fin_d_abonnement(numero, abonnement, age):
    return {"id": f"evt_{numero}", "type": "customer.subscription.deleted", "created": int(time.time()) - age, "data": {"object": {"id": abonnement}}}


def test_une_fin_d_abonnement_est_rattrapee_derriere_beaucoup_d_autres(client, db, stripe):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["status"] = "canceled"
    stripe.evenements = [*(fin_d_abonnement(n, f"sub_inconnu_{n}", 60) for n in range(230)), fin_d_abonnement(230, "sub_1", 3600)]
    assert billing_watch_service.catch_ended(db, maintenant()) == 1
    assert compte_de(db, cle).status == "pending_payment"


@pytest.mark.parametrize("jours, rattrapes", [(6, 1), (8, 0)])
def test_une_fin_d_abonnement_est_rattrapee_apres_plusieurs_jours_d_arret(client, db, stripe, jours, rattrapes):
    client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["status"] = "canceled"
    stripe.evenements = [fin_d_abonnement(1, "sub_1", jours * JOUR)]
    assert billing_watch_service.catch_ended(db, maintenant()) == rattrapes


def test_une_panne_pendant_le_rattrapage_des_fins_est_reprise(client, db, stripe):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["status"] = "canceled"
    stripe.evenements.append({"id": "evt_1", "type": "customer.subscription.deleted", "created": int(time.time()), "data": {"object": {"id": "sub_1"}}})
    for panne in ("GET events", "GET subscriptions"):
        stripe.pannes = {panne}
        assert billing_watch_service.catch_ended(db, maintenant()) == 0
    stripe.pannes = set()
    assert billing_watch_service.catch_ended(db, maintenant()) == 1
    assert compte_de(db, cle).status == "pending_payment"


def test_une_meme_boite_n_est_pas_inondee_par_plusieurs_comptes(client, db, stripe, emails, monkeypatch):
    monkeypatch.setitem(contract_service.MAILBOX_LIMITS, contract_service.CONTRACT, 2)
    adresses = ["victime@gmail.com", "vic.time@gmail.com", "victime+a@googlemail.com", "voisin@example.com"]
    for n, adresse in enumerate(adresses):
        client_abonne(client, db, stripe, f"sub_{n}", contact=adresse)
    emails.clear()
    assert contract_service.send_notices(db, maintenant()) == 3
    assert sorted(message["to"] for message in emails) == sorted([*adresses[:2], adresses[3]])
    assert db.query(BillingNotice).filter(BillingNotice.sent_at.is_(None)).one().attempts == 0


@pytest.mark.parametrize("nature", ["contrat", "résiliation"])
def test_des_comptes_ouverts_avec_l_adresse_d_un_client_ne_retardent_pas_ses_avis(client, db, stripe, emails, nature):
    comptes = [client_abonne(client, db, stripe, f"sub_{n}", contact="victime@example.com") for n in range(12)]
    if nature == "résiliation":
        contract_service.send_notices(db, maintenant())
        for n, (_, identifiant, client_stripe) in enumerate(comptes):
            stripe.abonnements[f"sub_{n}"].update(cancel_at_period_end=True)
            changer_statut(client, stripe, f"sub_{n}", identifiant, client_stripe, "active")
    emails.clear()
    assert contract_service.send_notices(db, maintenant()) == 12
    assert [message["to"] for message in emails] == ["victime@example.com"] * 12
    assert db.query(BillingNotice).filter(BillingNotice.sent_at.is_(None)).count() == 0


def test_des_contrats_en_nombre_ne_retardent_pas_une_confirmation_de_resiliation(client, db, stripe, emails, monkeypatch):
    monkeypatch.setattr(contract_service, "MAILBOX_LIMITS", {contract_service.CONTRACT: 2, contract_service.CANCELLATION: 2})
    comptes = [client_abonne(client, db, stripe, f"sub_{n}", contact="victime@example.com") for n in range(2)]
    contract_service.send_notices(db, maintenant())
    _, identifiant, client_stripe = comptes[0]
    stripe.abonnements["sub_0"].update(cancel_at_period_end=True)
    changer_statut(client, stripe, "sub_0", identifiant, client_stripe, "active")
    assert contract_service.send_notices(db, maintenant()) == 1


def test_chaque_type_d_avis_a_son_plafond_par_boite():
    limites = [contract_service._mailbox_limit(nature) for nature in (contract_service.CONTRACT, contract_service.CANCELLATION, contract_service.RENEWAL, contract_service.TRIAL_END, contract_service.FIRST_ALIAS)]
    assert limites == [50, 50, 10, 10, 10]


@pytest.mark.parametrize("connue", [True, False])
def test_au_dela_du_plafond_un_vrai_client_recoit_quand_meme_son_accuse(client, stripe, emails, monkeypatch, connue):
    monkeypatch.setattr(billing_routes, "WITHDRAWAL_RECEIPTS_PER_DAY", 0)
    if connue:
        stripe.adresses["cus_1"] = "camille@example.com"
    reponse = client.post("/billing/retractation/demande", json=DEMANDE)
    assert reponse.status_code == 200 and reponse.json()["receipt_sent"] is False
    assert [e["to"] for e in emails] == ["support@veilix.fr"] + ["camille@example.com"] * connue


def test_au_dela_du_plafond_l_accuse_ne_part_pas_a_une_autre_adresse(client, stripe, emails, monkeypatch):
    monkeypatch.setattr(billing_routes, "WITHDRAWAL_RECEIPTS_PER_DAY", 0)
    stripe.adresses["cus_1"] = "camille@example.com"
    client.post("/billing/retractation/demande", json={**DEMANDE, "email": "victime@example.com"})
    assert [e["to"] for e in emails] == ["support@veilix.fr"]


def test_tous_les_prelevements_en_pause_sont_relus(client, db, stripe):
    cle, *_ = client_abonne(client, db, stripe, "sub_vrai")
    vrai = stripe.abonnements.pop("sub_vrai")
    for n in range(120):
        stripe.abonnement(f"sub_p{n}", f"cus_p{n}", PRIX["pro_annuel"])["metadata"] = {billing_service.SUSPENSION_MARK: "1"}
    stripe.abonnements["sub_vrai"] = {**vrai, "metadata": {billing_service.SUSPENSION_MARK: "1"}}
    assert billing_watch_service.resume_active(db, maintenant()) == 1
    assert compte_de(db, cle).status == "active" and stripe.abonnements["sub_vrai"]["metadata"][billing_service.SUSPENSION_MARK] == ""


@pytest.mark.parametrize("type_, objet", [
    ("customer.subscription.updated", {"id": "sub_autre"}),
    ("invoice.paid", {"id": "in_autre", "parent": {"subscription_details": {"subscription": "sub_autre"}}}),
])
def test_un_message_sur_un_autre_abonnement_ne_touche_pas_le_compte(client, db, stripe, type_, objet):
    cle, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnement("sub_autre", client_stripe, PRIX["pro_annuel"], statut="unpaid")
    assert envoyer_evenement(client, type_, {**objet, "customer": client_stripe, "metadata": {"veilix_key": str(identifiant)}}).json() == {"status": "ignored"}
    compte = compte_de(db, cle)
    assert (compte.stripe_subscription_id, compte.subscription_status, compte.status) == ("sub_1", "active", "active")


def test_une_facture_ancienne_ne_remplace_pas_l_abonnement_d_un_compte_sans_acces(client, db, stripe):
    cle, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    resilier(client, stripe, "sub_1", identifiant, client_stripe)
    stripe.abonnement("sub_autre", client_stripe, PRIX["pro_annuel"], statut="active")
    objet = {"id": "in_autre", "customer": client_stripe, "parent": {"subscription_details": {"subscription": "sub_autre"}}}
    assert envoyer_evenement(client, "invoice.paid", objet).json() == {"status": "ignored"}
    assert compte_de(db, cle).stripe_subscription_id == "sub_1"


def test_un_pack_paye_trop_tard_est_rembourse_et_l_acces_retire(client, db, stripe, emails, monkeypatch):
    cle = inscrire_sans_code(client)
    assert payer(client, cle, "pack").status_code == 200
    compte = compte_de(db, cle)
    monkeypatch.setattr(pack_service, "assign_founder_number", lambda *_: None)
    db.query(Key).filter(Key.id == compte.id).update({Key.status: "active"})
    db.commit()
    stripe.abonnement("sub_1", compte.stripe_customer_id, PRIX["pack"], statut="active")
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    compte = compte_de(db, cle)
    assert (compte.status, compte.subscription_status, compte.plan, compte.founder_number) == ("pending_payment", "canceled", "pro", None)
    assert len(stripe.remboursements) == 1 and stripe.abonnements["sub_1"]["status"] == "canceled"


def test_une_facture_a_zero_ne_donne_pas_de_place_dans_le_pack(client, db, stripe):
    cle = inscrire_sans_code(client)
    payer(client, cle, "pack")
    compte = compte_de(db, cle)
    stripe.abonnement("sub_1", compte.stripe_customer_id, PRIX["pack"], statut="active")
    stripe.factures["in_auto_sub_1"].update(amount_paid=0, lines={"data": [{"amount": 4900, "pricing": {"price_details": {"price": PRIX["pack"]}}}]})
    envoyer_evenement(client, "checkout.session.completed", {"client_reference_id": str(compte.id), "customer": compte.stripe_customer_id, "subscription": "sub_1"})
    compte = compte_de(db, cle)
    assert (compte.plan, compte.founder_number) == ("pro", None)


@pytest.mark.parametrize("methode, chemin, corps, limite", [
    ("post", "/billing/retractation", {"name": "1", "email": "x"}, 10),
    ("post", "/billing/portal", {"cancel": "peut-être"}, 20),
    ("post", "/billing/checkout", {"plan": "inconnu"}, 120),
    ("get", "/billing/session/inconnue", None, 60),
])
def test_chaque_route_de_paiement_limite_les_essais_par_adresse(client, stripe, methode, chemin, corps, limite):
    options = {"json": corps} if corps else {}
    en_tete = entetes(inscrire_sans_code(client))
    codes = [client.request(methode, chemin, headers=en_tete, **options).status_code for _ in range(limite + 1)]
    assert 429 not in codes[:-1] and codes[-1] == 429
