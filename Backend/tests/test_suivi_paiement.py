import time
from datetime import timedelta

import pytest

from app.core import config
from app.models.billing_notice import BillingNotice
from app.models.key import Key
from app.services import beta_service, billing_service, billing_watch_service, contract_service
from tests.conftest import entetes
from tests.outils_paiement import PRIX, RETOUR_BETA, abonner, changer_statut, compte_de, inscrire_sans_code, rendre_admin

DECLARATION = {"name": "Camille Martin", "email": "camille@example.com"}
JOUR = 86400


@pytest.fixture(autouse=True)
def lance(monkeypatch):
    monkeypatch.setattr(config, "LAUNCH_AT", beta_service.now_utc() - timedelta(minutes=5))


def maintenant():
    return billing_service._now()


def client_abonne(client, db, stripe, abonnement, offre="pro", statut="active", contact=None):
    cle = inscrire_sans_code(client, contact=contact or f"{abonnement}@example.com")
    identifiant, client_stripe = abonner(client, db, stripe, cle, abonnement, offre, statut=statut)
    stripe.abonnements[abonnement]["created"] = stripe.abonnements[abonnement]["start_date"] = int(time.time()) - JOUR
    return cle, identifiant, client_stripe


def se_retracter(client, cle):
    return client.post("/billing/retractation", headers=entetes(cle), json=DECLARATION).json()


def vieillir(db, identifiant, **valeurs):
    db.query(Key).filter(Key.id == identifiant).update(valeurs)
    db.commit()


@pytest.mark.parametrize("lien", ["empreintes", "adresses"])
def test_un_second_remboursement_automatique_est_verifie_meme_avec_un_autre_compte(client, db, stripe, emails, lien):
    premiere, _, ancien = client_abonne(client, db, stripe, "sub_1")
    assert se_retracter(client, premiere)["status"] == "done"
    seconde, _, nouveau = client_abonne(client, db, stripe, "sub_2")
    valeurs = {"empreintes": ("fp_1", "fp_1"), "adresses": ("Camille@example.com", "camille@example.com")}[lien]
    getattr(stripe, lien).update(dict(zip((ancien, nouveau), valeurs)))
    emails.clear()
    corps = se_retracter(client, seconde)
    assert corps["status"] == "received" and len(stripe.remboursements) == 1
    assert stripe.abonnements["sub_2"]["status"] == "canceled"
    assert "déjà été demandée par ce client" in next(e["text"] for e in emails if e["subject"] == "Rétractation à traiter")


@pytest.mark.parametrize("premiere_adresse, seconde_adresse", [
    ("camille.martin@gmail.com", "camillemartin+2@gmail.com"),
    ("camillemartin@gmail.com", "Camille.Martin@googlemail.com"),
    ("camille+a@fastmail.com", "camille@fastmail.com"),
])
def test_une_variante_de_la_meme_boite_est_reconnue(client, db, stripe, premiere_adresse, seconde_adresse):
    premiere, _, ancien = client_abonne(client, db, stripe, "sub_1")
    stripe.adresses[ancien] = premiere_adresse
    assert se_retracter(client, premiere)["status"] == "done"
    seconde, _, nouveau = client_abonne(client, db, stripe, "sub_2")
    stripe.adresses[nouveau] = seconde_adresse
    assert se_retracter(client, seconde)["status"] == "received" and len(stripe.remboursements) == 1
    assert "camille" not in str(stripe.abonnements["sub_1"]["metadata"]).lower()


def test_une_reprise_de_la_meme_retractation_ne_compte_pas_deux_fois(client, db, stripe):
    cle, _, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.adresses[client_stripe] = "camille@gmail.com"
    stripe.pannes.add("POST refunds")
    assert se_retracter(client, cle)["status"] == "received"
    stripe.pannes.clear()
    assert billing_service.withdrawn_before(client_stripe, "sub_1") is False


def test_deux_clients_sans_rapport_sont_rembourses_chacun(client, db, stripe):
    for numero in (1, 2):
        cle, _, client_stripe = client_abonne(client, db, stripe, f"sub_{numero}")
        stripe.empreintes[client_stripe], stripe.adresses[client_stripe] = f"fp_{numero}", f"client{numero}@example.com"
        assert se_retracter(client, cle)["status"] == "done"
    assert len(stripe.remboursements) == 2


@pytest.mark.parametrize("panne", ["GET charges", "GET customers"])
def test_sans_verification_possible_le_support_prend_le_relais(client, db, stripe, emails, panne):
    cle, _, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.empreintes[client_stripe] = "fp_1"
    emails.clear()
    stripe.pannes.add(panne)
    assert se_retracter(client, cle)["status"] == "received" and stripe.remboursements == []
    assert any(e["subject"] == "Rétractation à traiter" for e in emails)


def test_une_carte_partagee_par_beaucoup_de_clients_est_verifiee_a_la_main(client, db, stripe, emails):
    cle, _, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.empreintes.update({client_stripe: "fp_1"} | {f"cus_autre_{n}": "fp_1" for n in range(billing_service.RELATED_CUSTOMERS_MAX)})
    assert se_retracter(client, cle)["status"] == "received" and stripe.remboursements == []


def test_un_message_de_fin_perdu_est_rattrape(client, db, stripe):
    cle, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["status"] = "canceled"
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    assert billing_watch_service.reconcile(db, maintenant()) == 1
    compte = compte_de(db, cle)
    assert (compte.subscription_status, compte.status) == ("canceled", "pending_payment")


def test_un_message_de_renouvellement_perdu_met_la_nouvelle_echeance(client, db, stripe):
    cle, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    billing_watch_service.reconcile(db, maintenant())
    compte = compte_de(db, cle)
    assert compte.status == "active" and compte.billing_period_end > maintenant()


def test_les_avantages_du_pack_partent_meme_si_le_message_se_perd(client, db, stripe):
    cle, identifiant, _ = client_abonne(client, db, stripe, "sub_1", offre="pack")
    article = stripe.abonnements["sub_1"]["items"]["data"][0]
    stripe.abonnements["sub_1"]["metadata"] = {billing_service.PACK_UNTIL_MARK: str(article["current_period_end"])}
    article["price"] = {"id": PRIX["pro_annuel"]}
    article["current_period_end"] += 365 * JOUR
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    assert compte_de(db, cle).plan == "pack"
    billing_watch_service.reconcile(db, maintenant())
    assert compte_de(db, cle).plan == "pro"


@pytest.mark.parametrize("heures", [1, -24])
def test_un_abonnement_a_jour_n_est_pas_relu(client, db, stripe, heures):
    _, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=heures))
    stripe.appels.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == 0 and stripe.appels == []


def test_une_panne_de_stripe_arrete_la_relecture_puis_elle_reprend(client, db, stripe):
    cles = []
    for numero in (1, 2):
        cle, identifiant, _ = client_abonne(client, db, stripe, f"sub_{numero}")
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
        cles.append(cle)
    stripe.appels.clear()
    stripe.pannes.add("GET subscriptions")
    assert billing_watch_service.reconcile(db, maintenant()) == 0 and len(stripe.appels) == 1
    assert all(compte_de(db, cle).status == "active" for cle in cles)
    stripe.pannes.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == 2


@pytest.mark.parametrize("erreur", [500, 400])
def test_un_abonnement_en_erreur_durable_ne_bloque_pas_les_suivants(client, db, stripe, erreur):
    comptes = [client_abonne(client, db, stripe, f"sub_{numero}") for numero in (1, 2)]
    for _, identifiant, _ in comptes:
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    stripe.codes["GET subscriptions/sub_1"] = erreur
    assert billing_watch_service.reconcile(db, maintenant()) == 1
    assert compte_de(db, comptes[1][0]).billing_period_end > maintenant()
    assert compte_de(db, comptes[0][0]).status == "active"


def test_une_reponse_inattendue_ne_bloque_pas_les_suivants(client, db, stripe, monkeypatch):
    comptes = [client_abonne(client, db, stripe, f"sub_{numero}") for numero in (1, 2)]
    for _, identifiant, _ in comptes:
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    stripe.abonnements["sub_1"]["cancel_at"] = "illisible"
    assert billing_watch_service.reconcile(db, maintenant()) == 1
    assert compte_de(db, comptes[1][0]).billing_period_end > maintenant()


def test_stripe_encombre_arrete_la_relecture_sans_reporter_les_comptes(client, db, stripe):
    for numero in (1, 2):
        _, identifiant, _ = client_abonne(client, db, stripe, f"sub_{numero}")
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    stripe.appels.clear()
    stripe.encombres.add("GET subscriptions")
    assert billing_watch_service.reconcile(db, maintenant()) == 0 and len(stripe.appels) == 1
    stripe.encombres.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == 2


@pytest.mark.parametrize("erreur", [401, 500, 503])
def test_une_panne_generale_ne_reporte_aucune_relecture(client, db, stripe, erreur):
    for numero in (1, 2):
        _, identifiant, _ = client_abonne(client, db, stripe, f"sub_{numero}")
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    stripe.codes["GET subscriptions/"] = erreur
    assert billing_watch_service.reconcile(db, maintenant()) == 0
    stripe.codes.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == 2


def test_un_abonnement_deja_relu_attend_six_heures(client, db, stripe):
    from sqlalchemy import text

    _, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    assert billing_watch_service.reconcile(db, maintenant()) == 1
    for heures, relus in ((5, 0), (7, 1)):
        vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
        db.execute(text("UPDATE rate_limits SET window_start = now() - make_interval(hours => :heures) WHERE bucket LIKE 'billing-check:%'"), {"heures": heures})
        db.commit()
        assert billing_watch_service.reconcile(db, maintenant()) == relus


def test_un_abonnement_introuvable_alerte_sans_couper_ni_bloquer_les_autres(client, db, stripe, emails):
    premier, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    second, autre, _ = client_abonne(client, db, stripe, "sub_2")
    for numero in (identifiant, autre):
        vieillir(db, numero, billing_period_end=maintenant() - timedelta(hours=3))
    del stripe.abonnements["sub_1"]
    emails.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == 1
    billing_watch_service.reconcile(db, maintenant())
    assert compte_de(db, premier).status == "active"
    assert compte_de(db, second).billing_period_end > maintenant()
    assert [e["subject"] for e in emails] == ["Abonnement Stripe introuvable"] and "sub_1" in emails[0]["text"]


def rembourser(stripe, montant=4800, intention="pi_auto_sub_1", **details):
    stripe.remboursements.append({"id": f"re_main_{len(stripe.remboursements)}", "payment_intent": intention, "amount": montant, "status": "succeeded", "created": int(time.time()), **details})


def surveiller(db, heures=0):
    from sqlalchemy import text

    db.execute(text("DELETE FROM rate_limits WHERE bucket LIKE 'refund-watch:%'"))
    db.commit()
    return billing_watch_service.alert_refunds(db, maintenant() + timedelta(hours=heures))


def test_un_remboursement_total_fait_a_la_main_previent_une_fois(client, db, stripe, emails):
    cle, *_ = client_abonne(client, db, stripe, "sub_1")
    rembourser(stripe)
    emails.clear()
    assert (surveiller(db), surveiller(db)) == (1, 0)
    [message] = emails
    assert message["subject"] == "Paiement remboursé, abonnement toujours actif"
    assert "sub_1" in message["text"] and "48,00 €" in message["text"]
    assert compte_de(db, cle).status == "active" and stripe.abonnements["sub_1"]["status"] == "active"


@pytest.mark.parametrize("cas", ["partiel", "echoue", "ancien", "termine", "resilie"])
def test_les_autres_remboursements_n_alertent_pas(client, db, stripe, emails, cas):
    client_abonne(client, db, stripe, "sub_1")
    details = {"partiel": {"montant": 1000}, "echoue": {"status": "failed"}, "ancien": {"created": int(time.time()) - 3 * JOUR}, "termine": {}, "resilie": {}}[cas]
    rembourser(stripe, **details)
    if cas == "termine":
        stripe.abonnements["sub_1"]["status"] = "canceled"
    if cas == "resilie":
        stripe.abonnements["sub_1"]["cancel_at_period_end"] = True
    emails.clear()
    assert surveiller(db) == 0 and emails == []


@pytest.mark.parametrize("erreur", [500, 400])
def test_un_paiement_en_erreur_n_empeche_pas_de_signaler_les_suivants(client, db, stripe, emails, erreur):
    for numero in (1, 2):
        client_abonne(client, db, stripe, f"sub_{numero}")
        rembourser(stripe, intention=f"pi_auto_sub_{numero}")
    stripe.codes["GET invoices/in_auto_sub_1"] = erreur
    emails.clear()
    assert surveiller(db) == 1
    assert len(emails) == 1 and "sub_2" in emails[0]["text"]
    stripe.codes.clear()
    assert surveiller(db) == 1


def test_une_panne_de_stripe_fait_reprendre_le_controle_des_remboursements_au_passage_suivant(client, db, stripe):
    client_abonne(client, db, stripe, "sub_1")
    rembourser(stripe)
    stripe.pannes.add("GET invoice_payments")
    assert billing_watch_service.alert_refunds(db, maintenant()) == 0
    stripe.pannes.clear()
    assert billing_watch_service.alert_refunds(db, maintenant()) == 1


def test_les_remboursements_ne_sont_relus_qu_une_fois_par_heure(client, db, stripe):
    client_abonne(client, db, stripe, "sub_1")
    billing_watch_service.alert_refunds(db, maintenant())
    stripe.appels.clear()
    billing_watch_service.alert_refunds(db, maintenant())
    assert stripe.appels == []


def test_une_alerte_non_partie_est_refaite(client, db, stripe, emails, monkeypatch):
    from app.services import email_service

    client_abonne(client, db, stripe, "sub_1")
    rembourser(stripe)
    with monkeypatch.context() as panne:
        panne.setattr(email_service, "send_message", lambda *_, **__: (_ for _ in ()).throw(RuntimeError("panne")))
        assert surveiller(db) == 0
    assert surveiller(db) == 1


def alterner(client, stripe, identifiant, client_stripe, fois):
    for tour in range(fois):
        fin = int(time.time()) + (30 + tour) * JOUR
        stripe.abonnements["sub_1"].update(cancel_at_period_end=True, cancel_at=fin)
        changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
        yield tour


def test_les_e_mails_de_contrat_sont_limites_par_jour_puis_reprennent(client, db, stripe, emails):
    from sqlalchemy import text

    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    emails.clear()
    for _ in alterner(client, stripe, identifiant, client_stripe, 6):
        contract_service.send_notices(db)
    assert len(emails) == contract_service.DAILY_NOTICES
    en_attente = db.query(BillingNotice).filter(BillingNotice.sent_at.is_(None)).all()
    assert en_attente and all(avis.attempts == 0 for avis in en_attente)
    emails.clear()
    db.execute(text("DELETE FROM rate_limits"))
    db.commit()
    contract_service.send_notices(db, maintenant() + timedelta(hours=2))
    assert len(emails) == 1 and "résiliation" in emails[0]["subject"]


def pack_a_renouveler(client, db, stripe, jours):
    cle, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1", offre="pack")
    stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"] = int(time.time()) + jours * JOUR
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    return identifiant, client_stripe


def test_des_allers_retours_entre_offres_ne_multiplient_pas_les_rappels(client, db, stripe, emails):
    identifiant, client_stripe = pack_a_renouveler(client, db, stripe, jours=60)
    emails.clear()
    for tour in range(8):
        stripe.abonnements["sub_1"]["items"]["data"][0]["price"] = {"id": PRIX["pack" if tour % 2 else "pro_annuel"]}
        changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
        contract_service.note_renewals(db, maintenant())
        contract_service.send_notices(db, maintenant())
    assert len(emails) == contract_service.DAILY_NOTICES


def test_les_derniers_jours_du_rappel_restent_limites(client, db, stripe, emails):
    identifiant, client_stripe = pack_a_renouveler(client, db, stripe, jours=60)
    emails.clear()
    proche = maintenant() + timedelta(days=27, hours=6)
    for tour in range(20):
        stripe.abonnements["sub_1"]["items"]["data"][0]["price"] = {"id": PRIX["pack" if tour % 2 else "pro_annuel"]}
        changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
        contract_service.note_renewals(db, proche)
        contract_service.send_notices(db, proche)
    assert len(emails) == contract_service.DAILY_NOTICES * contract_service.URGENT_FACTOR


@pytest.mark.parametrize("jours, envoye", [(60, False), (34, False), (32, True)])
def test_un_rappel_retarde_part_toujours_avant_la_date_legale(client, db, stripe, emails, jours, envoye):
    from app.core import rate_limit

    identifiant, _ = pack_a_renouveler(client, db, stripe, jours=60)
    contract_service.note_renewals(db, maintenant())
    for _ in range(contract_service.DAILY_NOTICES):
        rate_limit.record("contract-notice", str(identifiant), JOUR)
    emails.clear()
    contract_service.send_notices(db, maintenant() + timedelta(days=60 - jours, hours=-1))
    assert [e["subject"] for e in emails] == ["Votre abonnement Veilix se renouvelle bientôt"] * envoye


def test_la_limite_d_un_compte_ne_touche_pas_les_autres(client, db, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    for _ in alterner(client, stripe, identifiant, client_stripe, 5):
        contract_service.send_notices(db)
    emails.clear()
    client_abonne(client, db, stripe, "sub_2")
    contract_service.send_notices(db)
    assert [e["to"] for e in emails] == ["sub_2@example.com"]


def test_la_limite_ne_bloque_pas_la_file_comme_une_panne(client, db, stripe, emails):
    comptes = [client_abonne(client, db, stripe, f"sub_{numero}") for numero in range(1, 6)]
    from app.core import rate_limit

    for _, identifiant, _ in comptes[:4]:
        for _ in range(contract_service.DAILY_NOTICES):
            rate_limit.record("contract-notice", str(identifiant), JOUR)
    emails.clear()
    contract_service.send_notices(db)
    assert [e["to"] for e in emails] == ["sub_5@example.com"]


def suspendre(db, identifiant, raison="abuse"):
    vieillir(db, identifiant, status="suspended", suspension_reason=raison)


@pytest.fixture
def admin(client, db):
    from tests.conftest import inscrire

    cle = inscrire(client, plan="pack")
    rendre_admin(db, cle)
    return cle


@pytest.mark.parametrize("statut", ["active", "trialing", "past_due", "unpaid"])
def test_un_compte_suspendu_n_est_plus_preleve(client, db, stripe, statut):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, statut)
    stripe.factures["in_brouillon"] = {"id": "in_brouillon", "amount_paid": 0, "status": "draft", "subscription": "sub_1", "customer": client_stripe}
    stripe.factures["in_ouverte"] = {"id": "in_ouverte", "amount_paid": 0, "status": "open", "subscription": "sub_1", "customer": client_stripe}
    suspendre(db, identifiant)
    assert billing_watch_service.pause_suspended(db, maintenant()) == 1
    assert stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}
    assert stripe.abonnements["sub_1"]["status"] == statut
    assert {stripe.factures[nom]["status"] for nom in ("in_brouillon", "in_ouverte")} == {"void"}
    assert stripe.remboursements == []
    stripe.appels.clear()
    assert billing_watch_service.pause_suspended(db, maintenant()) == 0 and stripe.appels == []


def test_la_reactivation_reprend_les_prelevements(client, db, stripe, admin):
    cle, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    suspendre(db, identifiant)
    billing_watch_service.pause_suspended(db, maintenant())
    assert client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(admin)).json() == {"status": "active"}
    assert stripe.abonnements["sub_1"]["pause_collection"] is None
    assert compte_de(db, cle).status == "active"


def test_une_panne_pendant_la_reactivation_ne_laisse_pas_un_compte_gratuit(client, db, stripe, admin):
    cle, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    suspendre(db, identifiant)
    billing_watch_service.pause_suspended(db, maintenant())
    stripe.pannes.add("POST subscriptions")
    assert client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(admin)).status_code == 502
    assert compte_de(db, cle).status == "suspended"


@pytest.fixture
def testeur_suspendu(client, db, stripe):
    from tests.conftest import inscrire

    cle = inscrire(client)
    identifiant, _ = abonner(client, db, stripe, cle, "sub_1")
    suspendre(db, identifiant, raison="feedback")
    billing_watch_service.pause_suspended(db, maintenant())
    assert stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}
    return cle, identifiant


def rendre_un_avis(client, cle):
    return client.post("/beta/feedback", headers=entetes(cle), json=RETOUR_BETA)


def test_un_avis_rendu_reprend_les_prelevements(client, db, stripe, testeur_suspendu):
    cle, _ = testeur_suspendu
    assert rendre_un_avis(client, cle).status_code == 200
    assert compte_de(db, cle).status == "active" and stripe.abonnements["sub_1"]["pause_collection"] is None


def test_une_reprise_ratee_apres_un_avis_est_rattrapee(client, db, stripe, testeur_suspendu):
    cle, _ = testeur_suspendu
    stripe.pannes.add("POST subscriptions")
    assert rendre_un_avis(client, cle).status_code == 200
    stripe.pannes.clear()
    assert compte_de(db, cle).status == "active" and stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}
    assert billing_watch_service.resume_active(db, maintenant()) == 1
    assert stripe.abonnements["sub_1"]["pause_collection"] is None
    stripe.appels.clear()
    assert billing_watch_service.resume_active(db, maintenant()) == 0 and stripe.appels == []


def test_le_rattrapage_ne_touche_pas_un_compte_encore_suspendu(client, db, stripe, testeur_suspendu):
    assert billing_watch_service.resume_active(db, maintenant()) == 0
    assert stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}


def test_une_reprise_en_erreur_ne_bloque_pas_les_autres(client, db, stripe):
    for numero in (1, 2):
        _, identifiant, _ = client_abonne(client, db, stripe, f"sub_{numero}")
        suspendre(db, identifiant)
        billing_watch_service.pause_suspended(db, maintenant())
        vieillir(db, identifiant, status="active", suspension_reason=None)
    stripe.codes["POST subscriptions/sub_1"] = 500
    assert billing_watch_service.resume_active(db, maintenant()) == 1
    assert stripe.abonnements["sub_2"]["pause_collection"] is None


def test_les_anciens_abonnements_resilies_ne_cachent_pas_une_reprise(client, db, stripe):
    marque = {billing_service.SUSPENSION_MARK: "1"}
    for numero in range(100):
        stripe.abonnement(f"sub_ancien_{numero}", "cus_ancien", PRIX["pro_mensuel"], statut="canceled")["metadata"] = marque
    client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"].update(metadata=dict(marque), pause_collection={"behavior": "void"})
    assert billing_watch_service.resume_active(db, maintenant()) == 1


def test_une_recherche_en_panne_est_refaite_au_passage_suivant(client, db, stripe, testeur_suspendu):
    _, identifiant = testeur_suspendu
    vieillir(db, identifiant, status="active", suspension_reason=None)
    stripe.pannes.add("GET subscriptions")
    assert billing_watch_service.resume_active(db, maintenant()) == 0
    stripe.pannes.clear()
    assert billing_watch_service.resume_active(db, maintenant()) == 1


def test_un_compte_suspendu_de_nouveau_est_remis_en_pause(client, db, stripe, admin):
    _, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    for _ in range(2):
        suspendre(db, identifiant)
        assert billing_watch_service.pause_suspended(db, maintenant()) == 1
        client.post(f"/admin/beta/keys/{identifiant}/reactivate", headers=entetes(admin))


def test_un_message_stripe_remet_la_pause_en_accord_avec_le_compte(client, db, stripe):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    suspendre(db, identifiant)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    assert stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}
    vieillir(db, identifiant, status="active", suspension_reason=None)
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    assert stripe.abonnements["sub_1"]["pause_collection"] is None


def test_une_pause_decidee_dans_stripe_n_est_pas_levee(client, db, stripe):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    stripe.abonnements["sub_1"]["pause_collection"] = {"behavior": "void"}
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    assert stripe.abonnements["sub_1"]["pause_collection"] == {"behavior": "void"}


def test_un_compte_actif_n_est_jamais_mis_en_pause(client, db, stripe):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, "sub_1")
    billing_watch_service.pause_suspended(db, maintenant())
    changer_statut(client, stripe, "sub_1", identifiant, client_stripe, "active")
    assert not stripe.abonnements["sub_1"].get("pause_collection")


@pytest.mark.parametrize("suspendu", [True, False])
def test_un_compte_suspendu_recoit_son_rappel_qui_dit_que_rien_n_est_preleve(client, db, stripe, emails, suspendu):
    _, identifiant, _ = client_abonne(client, db, stripe, "sub_1", offre="pack")
    fin = maintenant() + timedelta(days=60)
    stripe.abonnements["sub_1"]["items"]["data"][0]["current_period_end"] = int(time.time()) + 60 * JOUR
    vieillir(db, identifiant, billing_period_end=fin)
    if suspendu:
        suspendre(db, identifiant)
    emails.clear()
    assert contract_service.note_renewals(db, maintenant()) == 1
    contract_service.send_notices(db, maintenant())
    [message] = [e for e in emails if e["subject"] == "Votre abonnement Veilix se renouvelle bientôt"]
    for phrase in ("tant que votre compte est suspendu", "while your account is suspended"):
        assert (phrase in message["text"]) is suspendu and (phrase in message["html"]) is suspendu


def test_les_controles_font_partie_des_taches_planifiees(client, db, stripe):
    rapport = beta_service.tick(db)
    assert {"subscriptions_checked", "refunds_flagged", "collections_paused", "collections_resumed"} <= rapport.keys()


def test_rien_n_est_controle_quand_le_paiement_est_ferme(client, db, stripe, monkeypatch):
    _, identifiant, _ = client_abonne(client, db, stripe, "sub_1")
    vieillir(db, identifiant, billing_period_end=maintenant() - timedelta(hours=3))
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    stripe.appels.clear()
    assert billing_watch_service.reconcile(db, maintenant()) == billing_watch_service.alert_refunds(db, maintenant()) == billing_watch_service.pause_suspended(db, maintenant()) == billing_watch_service.resume_active(db, maintenant()) == 0
    assert stripe.appels == []


def test_la_facture_porte_l_identite_du_vendeur(client, db, stripe, monkeypatch):
    identite = {"LEGAL_NAME": "Camille Exemple", "LEGAL_ADDRESS": "1 rue de l'Exemple, 75001 Paris", "LEGAL_PHONE": "01 02 03 04 05", "LEGAL_RCS_CITY": "Paris", "LEGAL_SIRET": "12345678900012"}
    for nom, valeur in identite.items():
        monkeypatch.setattr(config, nom, valeur)
    client_abonne(client, db, stripe, "sub_1")
    creation = next(donnees for methode, chemin, donnees in stripe.appels if (methode, chemin) == ("POST", "customers"))
    pied = creation["invoice_settings[footer]"]
    for attendu in ("Camille Exemple EI", "1 rue de l'Exemple", "123 456 789 00012", "RCS Paris 123 456 789", config.INVOICE_FOOTER):
        assert attendu in pied


def test_sans_identite_la_facture_garde_la_mention_de_tva(client, db, stripe):
    client_abonne(client, db, stripe, "sub_1")
    creation = next(donnees for methode, chemin, donnees in stripe.appels if (methode, chemin) == ("POST", "customers"))
    assert creation["invoice_settings[footer]"] == config.INVOICE_FOOTER
