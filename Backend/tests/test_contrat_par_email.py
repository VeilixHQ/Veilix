import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.core import config
from app.models.billing_notice import BillingNotice
from app.services import beta_service, billing_service, contract_service, email_service, withdrawal_service
from tests.outils_paiement import PRIX, abonner, changer_statut, inscrire_sans_code, resilier
from tests.test_facturation_durcie import lance

__all__ = ["lance"]

RACINE = Path(__file__).resolve().parents[2]
CONFIRMATION = "Confirmation de votre abonnement Veilix"
RESILIATION = "Votre résiliation est enregistrée"
RAPPEL = "Votre abonnement Veilix se renouvelle bientôt"


def maintenant():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def plus_tard(**duree):
    return maintenant() + timedelta(**(duree or {"minutes": 10}))


def passer(db, moment=None):
    moment = moment or maintenant()
    beta_service.tick(db, moment)
    return contract_service.send_notices(db, moment)


def recus(emails, sujet):
    return [message for message in emails if message["subject"] == sujet]


def compte_de_numero(db, identifiant):
    db.expire_all()
    return db.get(contract_service.Key, identifiant)


def client_abonne(client, db, stripe, offre="pro", statut="active", prix=None, contact="cliente@example.com"):
    cle = inscrire_sans_code(client, contact=contact)
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a", offre=offre, statut=statut)
    if prix:
        stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = prix
        changer_statut(client, stripe, "sub_a", identifiant, client_stripe, statut)
    stripe.abonnements["sub_a"]["start_date"] = int(time.time())
    return cle, identifiant, client_stripe


def test_la_souscription_est_confirmee_une_seule_fois(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    assert passer(db) == 1
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    assert passer(db) == 0
    [message] = recus(emails, CONFIRMATION)
    assert message["to"] == "cliente@example.com"


def test_la_confirmation_contient_les_informations_du_contrat(client, db, lance, stripe, emails, monkeypatch):
    for nom, valeur in {"NAME": "Camille Exemple", "ADDRESS": "1 rue de Test, 75000 Paris", "PHONE": "+33 1 00 00 00 00", "SIRET": "12345678900011", "RCS_CITY": "Paris"}.items():
        monkeypatch.setattr(config, f"LEGAL_{nom}", valeur)
    client_abonne(client, db, stripe)
    passer(db)
    texte = recus(emails, CONFIRMATION)[0]["text"]
    for attendu in (
        "Pro mensuel", "4,50 € par mois", "article 293 B du CGI", "100 alias actifs", "se renouvelle automatiquement chaque mois",
        "Camille Exemple", "1 rue de Test, 75000 Paris", "+33 1 00 00 00 00", "123 456 789 00011", "RCS Paris 123 456 789", "support@veilix.fr",
        "/retractation", "/resiliation\n", "/en/cancellation\n", "CM2C", "litiges@cm2c.net", "garantie légale de conformité",
        "Je vous notifie par la présente ma rétractation du contrat", "Pro, monthly", "€4.50 per month", "I hereby give notice that I withdraw",
    ):
        assert attendu in texte.replace("\u00a0", " "), attendu


def test_la_confirmation_joint_les_conditions_completes(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe)
    passer(db)
    [(genre, (nom, contenu, type_))] = recus(emails, CONFIRMATION)[0]["_files"]
    assert (genre, nom, type_) == ("attachment", "conditions-veilix.txt", "text/plain")
    assert contenu.startswith(b"\xef\xbb\xbf")
    texte = contenu.decode("utf-8-sig")
    conditions = json.loads((RACINE / "veilix-frontend/app/conditions-utilisation/conditions.json").read_text(encoding="utf-8"))
    for langue in ("fr", "en"):
        for partie in ("cgu", "cgv"):
            for article in conditions[langue]["sections"][partie]:
                assert article["title"] in texte
                for paragraphe in article.get("box", []):
                    assert paragraphe.partition("{recipient}")[0] in texte
    assert "{" not in texte
    assert "49 rue de Ponthieu" in texte


def test_sans_identite_configuree_la_confirmation_renvoie_aux_mentions_legales(client, db, lance, stripe, emails, monkeypatch):
    monkeypatch.setattr(config, "LEGAL_NAME", "")
    client_abonne(client, db, stripe)
    passer(db)
    assert "/mentions-legales" in recus(emails, CONFIRMATION)[0]["text"]


def test_l_essai_annonce_la_date_du_premier_paiement(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe, statut="trialing")
    passer(db)
    texte = recus(emails, CONFIRMATION)[0]["text"]
    assert "Essai gratuit jusqu'au" in texte
    assert "Premier paiement" in texte
    assert "Prochain renouvellement" not in texte


def test_la_date_limite_de_retractation_part_de_la_souscription(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe, statut="trialing")
    debut = stripe.abonnements["sub_a"]["start_date"]
    stripe.abonnements["sub_a"]["trial_end"] = debut + 14 * 86400
    passer(db)
    limite = withdrawal_service.last_day(withdrawal_service._local_day(debut))
    texte = recus(emails, CONFIRMATION)[0]["text"]
    assert f"jusqu'au {email_service.day_fr(email_service._noon(limite))} inclus" in texte


def test_le_changement_d_offre_confirme_le_nouveau_contrat(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    stripe.facture_payee("sub_a", intention="pi_pack")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    messages = recus(emails, CONFIRMATION)
    assert len(messages) == 2
    assert "49,00 € par an" in messages[1]["text"].replace("\u00a0", " ")
    assert "n° 1" in messages[1]["text"].replace("\u00a0", " ")


@pytest.mark.parametrize("ouverts", [True, False])
def test_les_domaines_personnalises_ne_sont_annonces_que_s_ils_sont_ouverts(client, db, lance, stripe, emails, monkeypatch, ouverts):
    monkeypatch.setattr(config, "CUSTOM_DOMAINS_ENABLED", ouverts)
    client_abonne(client, db, stripe, offre="pack")
    passer(db)
    texte = recus(emails, CONFIRMATION)[0]["text"]
    assert ("domaines personnalisés" in texte, "custom domains" in texte) == (ouverts, ouverts)
    assert "sans engagement" not in texte


def test_un_pack_non_paye_n_est_pas_confirme(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert len(recus(emails, CONFIRMATION)) == 1


def test_sans_adresse_de_contact_l_e_mail_du_paiement_sert(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe, contact=None)
    stripe.adresses["cus_1"] = "paiement@example.com"
    passer(db)
    assert recus(emails, CONFIRMATION)[0]["to"] == "paiement@example.com"


def test_un_echec_d_envoi_est_repris_au_passage_suivant(client, db, lance, stripe, emails, monkeypatch):
    client_abonne(client, db, stripe)
    envoi = contract_service.email_service.send_contract
    monkeypatch.setattr(contract_service.email_service, "send_contract", lambda *a, **k: (_ for _ in ()).throw(contract_service.email_service.SendError("panne")))
    assert passer(db) == 0
    monkeypatch.setattr(contract_service.email_service, "send_contract", envoi)
    assert passer(db, plus_tard()) == 1


def test_une_panne_de_stripe_garde_la_confirmation_en_attente(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe)
    stripe.pannes.add("GET subscriptions")
    assert passer(db) == 0
    stripe.pannes.clear()
    assert passer(db, plus_tard()) == 1


def test_une_adresse_illisible_ne_bloque_pas_les_suivants(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe)
    suivante = inscrire_sans_code(client, contact="suivante@example.com")
    abonner(client, db, stripe, suivante, "sub_b")
    stripe.abonnements["sub_b"]["start_date"] = int(time.time())
    premiere = db.query(BillingNotice).order_by(BillingNotice.id).first()
    db.execute(contract_service.Key.__table__.update().where(contract_service.Key.id == premiere.key_id).values(contact_email="abime"))
    db.commit()
    assert passer(db) == 1
    assert [message["to"] for message in recus(emails, CONFIRMATION)] == ["suivante@example.com"]


def test_un_contrat_termine_avant_l_envoi_n_est_plus_confirme(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    resilier(client, stripe, "sub_a", identifiant, client_stripe)
    passer(db)
    assert recus(emails, CONFIRMATION) == []


@pytest.mark.parametrize("champ", ["cancel_at_period_end", "cancel_at"])
def test_la_resiliation_programmee_est_confirmee_avec_sa_date(client, db, lance, stripe, emails, champ):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    fin = stripe.abonnements["sub_a"]["items"]["data"][0]["current_period_end"]
    stripe.abonnements["sub_a"][champ] = True if champ == "cancel_at_period_end" else fin
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    [message] = recus(emails, RESILIATION)
    from app.core.dates import date_fr

    assert date_fr(datetime.fromtimestamp(fin, timezone.utc).replace(tzinfo=None)) in message["text"]
    assert "Aucun nouveau paiement" in message["text"]


def test_une_resiliation_annulee_puis_reprise_est_confirmee_de_nouveau(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    for annulee in (True, False, True):
        stripe.abonnements["sub_a"]["cancel_at_period_end"] = annulee
        changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
        passer(db)
    assert len(recus(emails, RESILIATION)) == 2


def test_une_resiliation_aussitot_annulee_n_envoie_rien(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    for annulee in (True, False):
        stripe.abonnements["sub_a"]["cancel_at_period_end"] = annulee
        changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert recus(emails, RESILIATION) == []


def annuel(client, db, stripe, jours):
    fin = int(time.time()) + jours * 86400
    cle = inscrire_sans_code(client, contact="annuelle@example.com")
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a")
    abonnement = stripe.abonnements["sub_a"]
    abonnement["items"]["data"][0].update({"price": {"id": PRIX["pro_annuel"]}, "current_period_end": fin})
    abonnement["start_date"] = int(time.time())
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    return cle, identifiant, client_stripe


def test_le_renouvellement_annuel_est_rappele_une_fois_avec_la_date_limite(client, db, lance, stripe, emails):
    annuel(client, db, stripe, 70)
    passer(db)
    passer(db)
    [message] = recus(emails, RAPPEL)
    assert message["to"] == "annuelle@example.com"
    assert "Date limite pour ne pas renouveler" in message["text"]
    assert "36,00 €" in message["text"].replace("\u00a0", " ")
    assert "border" in message["html"]
    assert "Date limite pour ne pas renouveler" in message["html"]


@pytest.mark.parametrize("jours, attendus", [(20, 0), (31, 0), (33, 1), (74, 1), (80, 0), (300, 0)])
def test_le_rappel_part_entre_trois_mois_et_un_mois_avant(client, db, lance, stripe, emails, jours, attendus):
    annuel(client, db, stripe, jours)
    passer(db)
    assert len(recus(emails, RAPPEL)) == attendus


def test_aucun_rappel_pour_un_abonnement_deja_resilie(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 60)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert recus(emails, RAPPEL) == []


def test_le_rappel_revient_l_annee_suivante(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 60)
    passer(db)
    stripe.renouveler("sub_a")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db, maintenant() + timedelta(days=365))
    assert len(recus(emails, RAPPEL)) == 2


def test_rien_ne_part_quand_le_paiement_est_ferme(client, db, lance, stripe, emails, monkeypatch):
    client_abonne(client, db, stripe)
    monkeypatch.setattr(config, "STRIPE_SECRET_KEY", "")
    assert not billing_service.configured()
    assert contract_service.send_notices(db, maintenant()) == 0
    assert contract_service.note_renewals(db, maintenant()) == 0
    assert recus(emails, CONFIRMATION) == []


def test_les_avis_disparaissent_avec_le_compte(client, db, lance, stripe):
    _, identifiant, _ = client_abonne(client, db, stripe)
    assert db.query(BillingNotice).filter(BillingNotice.key_id == identifiant).count() == 1
    db.execute(contract_service.Key.__table__.delete().where(contract_service.Key.id == identifiant))
    db.commit()
    assert db.query(BillingNotice).count() == 0


def test_les_conditions_jointes_sont_celles_du_site():
    site = (RACINE / "veilix-frontend/app/conditions-utilisation/conditions.json").read_bytes()
    assert (RACINE / "Backend/app/documents/conditions.json").read_bytes() == site


def test_l_identite_du_vendeur_arrive_jusqu_au_serveur():
    compose = (RACINE / "deploy/app/compose.yml").read_text(encoding="utf-8")
    api = compose[compose.index("\n  api:"):compose.index("\n  web:")]
    exemple = (RACINE / "deploy/app/env.example").read_text(encoding="utf-8")
    assert "env_file:\n      - ${STACK_ENV_FILE:?}" in api
    for nom in ("NAME", "ADDRESS", "PHONE", "SIRET", "RCS_CITY"):
        assert f"\nLEGAL_{nom}=" in exemple
        assert f"LEGAL_{nom}:" not in api


def test_le_bouton_resilier_ouvre_directement_la_resiliation(client, db, lance, stripe):
    from tests.conftest import entetes

    cle, _, _ = client_abonne(client, db, stripe)
    reponse = client.post("/billing/portal", headers=entetes(cle), json={"cancel": True})
    assert reponse.status_code == 200
    donnees = [donnees for _, chemin, donnees in stripe.appels if chemin == "billing_portal/sessions"][-1]
    assert donnees["flow_data[type]"] == "subscription_cancel"
    assert donnees["flow_data[subscription_cancel][subscription]"] == "sub_a"

    client.post("/billing/portal", headers=entetes(cle))
    donnees = [donnees for _, chemin, donnees in stripe.appels if chemin == "billing_portal/sessions"][-1]
    assert "flow_data[type]" not in donnees


def test_si_stripe_refuse_l_acces_direct_l_espace_habituel_s_ouvre(client, db, lance, stripe):
    from tests.conftest import entetes

    cle, _, _ = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    assert client.post("/billing/portal", headers=entetes(cle), json={"cancel": True}).status_code == 200


def test_un_pack_avec_periode_offerte_est_confirme_puis_sa_resiliation_aussi(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, offre="pack", statut="trialing")
    assert compte_de_numero(db, identifiant).plan == "pro"
    passer(db)
    [message] = recus(emails, CONFIRMATION)
    assert "Pack de lancement" in message["text"]
    assert "Premier paiement" in message["text"]
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "trialing")
    passer(db)
    assert len(recus(emails, RESILIATION)) == 1


def test_la_resiliation_d_un_pack_impaye_est_confirmee(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert len(recus(emails, RESILIATION)) == 1


def test_le_rappel_annonce_l_offre_pro_quand_le_retour_au_pro_est_prevu(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, offre="pack")
    passer(db)
    abonnement = stripe.abonnements["sub_a"]
    fin = int(time.time()) + 60 * 86400
    abonnement["items"]["data"][0].update({"price": {"id": PRIX["pro_annuel"]}, "current_period_end": fin})
    abonnement["metadata"][billing_service.PACK_UNTIL_MARK] = str(fin)
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    [message] = recus(emails, RAPPEL)
    texte = message["text"].replace("\u00a0", " ")
    assert "36,00 €" in texte
    assert "Pro annuel" in texte
    assert "49,00 €" not in texte


def test_le_rappel_part_encore_quand_la_resiliation_est_annulee(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 70)
    for annulee, attendus in ((True, 0), (False, 1)):
        stripe.abonnements["sub_a"]["cancel_at_period_end"] = annulee
        changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
        passer(db)
        assert len(recus(emails, RAPPEL)) == attendus


def test_un_rappel_en_attente_puis_resilie_revient_apres_la_reprise(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 70)
    contract_service.note_renewals(db, maintenant())
    for annulee, attendus in ((True, 0), (False, 1)):
        stripe.abonnements["sub_a"]["cancel_at_period_end"] = annulee
        changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
        passer(db)
        assert len(recus(emails, RAPPEL)) == attendus


def test_un_changement_d_offre_avant_l_envoi_ne_confirme_que_la_derniere_offre(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["items"]["data"][0]["price"]["id"] = PRIX["pack"]
    stripe.facture_payee("sub_a", intention="pi_pack")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    [message] = recus(emails, CONFIRMATION)
    assert "Pack de lancement" in message["text"]


def test_un_rappel_perime_n_est_pas_envoye_apres_le_renouvellement(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 60)
    contract_service.note_renewals(db, maintenant())
    stripe.renouveler("sub_a")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert recus(emails, RAPPEL) == []


def test_un_prix_retire_de_la_vente_reste_confirme_et_rappele(client, db, lance, stripe, emails):
    annuel(client, db, stripe, 60)
    stripe.prix[PRIX["pro_annuel"]]["active"] = False
    billing_service._PRICE_CACHE.clear()
    passer(db)
    [message] = recus(emails, CONFIRMATION)
    assert "36,00 € par an" in message["text"].replace("\u00a0", " ")
    assert "36,00 € par an" in recus(emails, RAPPEL)[0]["text"].replace("\u00a0", " ")


def test_un_delai_de_retractation_passe_n_est_pas_annonce(client, db, lance, stripe, emails):
    _, _, _ = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["start_date"] = int(time.time()) - 400 * 86400
    passer(db)
    texte = recus(emails, CONFIRMATION)[0]["text"]
    for absent in ("DROIT DE RÉTRACTATION", "FORMULAIRE DE RÉTRACTATION", "RIGHT OF WITHDRAWAL", "WITHDRAWAL FORM"):
        assert absent not in texte
    assert "RÉSILIER" in texte


def test_une_resiliation_arrivee_a_terme_avant_l_envoi_est_quand_meme_confirmee(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    fin = int(time.time()) - 60
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    stripe.abonnements["sub_a"]["items"]["data"][0]["current_period_end"] = fin
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    stripe.abonnements["sub_a"]["ended_at"] = fin
    resilier(client, stripe, "sub_a", identifiant, client_stripe)
    passer(db)
    [message] = recus(emails, RESILIATION)
    assert "Votre contrat est terminé" in message["text"]
    assert "Jusqu'à cette date" not in message["text"]


def test_un_contrat_arrete_avant_la_date_prevue_n_annonce_pas_cette_date(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    stripe.abonnements["sub_a"]["ended_at"] = int(time.time())
    resilier(client, stripe, "sub_a", identifiant, client_stripe)
    passer(db)
    assert recus(emails, RESILIATION) == []


def test_la_resiliation_d_un_paiement_en_retard_ne_promet_pas_l_absence_de_prelevement(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "past_due")
    passer(db)
    [message] = recus(emails, RESILIATION)
    assert "Aucun nouveau paiement ne sera prélevé" not in message["text"]
    assert "peut encore être prélevé" in message["text"]


def test_les_essais_s_espacent_puis_s_arretent_avec_une_alerte(client, db, lance, stripe, emails, monkeypatch, caplog):
    client_abonne(client, db, stripe)
    essais = []

    def panne(*_, **__):
        essais.append(1)
        raise contract_service.email_service.SendError("refus")

    monkeypatch.setattr(contract_service.email_service, "send_contract", panne)
    depart = maintenant()
    for minutes in range(0, 24 * 60, 10):
        contract_service.send_notices(db, depart + timedelta(minutes=minutes))
    assert 5 <= len(essais) <= 10
    for jour in range(2, 90):
        contract_service.send_notices(db, depart + timedelta(days=jour))
    assert len(essais) == contract_service.MAX_ATTEMPTS
    assert any("abandonné" in ligne.message for ligne in caplog.records)


def test_une_panne_generale_n_essaie_que_quelques_avis(client, db, lance, stripe, emails):
    client_abonne(client, db, stripe)
    for lettre in "bcdef":
        cle = inscrire_sans_code(client, contact=f"{lettre}@example.com")
        abonner(client, db, stripe, cle, f"sub_{lettre}")
        stripe.abonnements[f"sub_{lettre}"]["start_date"] = int(time.time())
    stripe.pannes.add("GET subscriptions")
    stripe.appels.clear()
    contract_service.send_notices(db, maintenant())
    assert len([chemin for _, chemin, _ in stripe.appels if chemin.startswith("subscriptions/")]) == contract_service.MAX_CONSECUTIVE_FAILURES
    stripe.pannes.clear()
    assert contract_service.send_notices(db, plus_tard()) == 6


def test_un_avis_efface_pendant_son_envoi_ne_bloque_pas_les_suivants(client, db, lance, stripe, emails, monkeypatch):
    client_abonne(client, db, stripe)
    cle = inscrire_sans_code(client, contact="suivante@example.com")
    abonner(client, db, stripe, cle, "sub_b")
    stripe.abonnements["sub_b"]["start_date"] = int(time.time())
    envoi = contract_service.email_service.send_contract

    def efface(adresse, *reste):
        if adresse == "cliente@example.com":
            from app.db.session import SessionLocal

            with SessionLocal() as autre:
                autre.query(BillingNotice).filter(BillingNotice.reference.like("sub_a:%")).delete()
                autre.commit()
        envoi(adresse, *reste)

    monkeypatch.setattr(contract_service.email_service, "send_contract", efface)
    assert contract_service.send_notices(db, maintenant()) == 2


def test_un_compte_supprime_pendant_l_envoi_ne_laisse_pas_de_trace(client, db, lance, stripe, emails, monkeypatch):
    from app.db.session import SessionLocal
    from app.models.key import Key

    cle, identifiant, _ = client_abonne(client, db, stripe)
    db.query(BillingNotice).delete()
    db.add(BillingNotice(key_id=identifiant, kind="cancellation", reference="sub_1:2027-01-01T00:00", created_at=maintenant()))
    db.commit()

    def disparaitre(*_):
        db.rollback()
        with SessionLocal() as autre:
            autre.query(Key).filter(Key.id == identifiant).delete()
            autre.commit()
        return contract_service.OUTDATED

    monkeypatch.setattr(contract_service, "_attempt", disparaitre)
    assert contract_service.send_notices(db) == 0


def test_un_abonnement_impaye_garde_l_acces_direct_a_la_resiliation(client, db, lance, stripe):
    from tests.conftest import entetes

    cle, identifiant, client_stripe = client_abonne(client, db, stripe)
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "unpaid")
    assert client.post("/billing/portal", headers=entetes(cle), json={"cancel": True}).status_code == 200
    donnees = [donnees for _, chemin, donnees in stripe.appels if chemin == "billing_portal/sessions"][-1]
    assert donnees["flow_data[type]"] == "subscription_cancel"


def test_la_resiliation_d_un_abonnement_impaye_est_confirmee_sans_promettre_l_acces(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "unpaid")
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "unpaid")
    passer(db)
    [message] = recus(emails, RESILIATION)
    assert "Votre accès reste suspendu" in message["text"]
    assert "rien ne change" not in message["text"]
    assert "Vos alias ne transfèrent plus les messages" in message["text"]


def test_les_avis_partent_a_part_des_taches_de_fond(client, db, lance, stripe, emails):
    from app.core import scheduler

    client_abonne(client, db, stripe)
    beta_service.tick(db)
    assert recus(emails, CONFIRMATION) == []
    assert scheduler.contracts_once() == 1
    assert len(recus(emails, CONFIRMATION)) == 1
    assert scheduler.contracts_once() == 0


def test_la_version_acceptee_a_l_inscription_est_celle_des_conditions():
    from app.services import access_service

    mois = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre")
    jour, nom, annee = json.loads(contract_service.CONDITIONS.read_text(encoding="utf-8"))["fr"]["updated"].split()[-3:]
    date = f"{annee}-{mois.index(nom) + 1:02d}-{int(jour.removesuffix('er')):02d}"
    assert access_service.OPEN_TERMS_VERSION == f"cgu-{date}"
    assert access_service.BETA_TERMS_VERSION == f"beta-{date}"


def test_les_conditions_jointes_reproduisent_la_loi_et_le_formulaire(monkeypatch):
    for nom, valeur in {"LEGAL_NAME": "Camille Exemple", "LEGAL_ADDRESS": "1 rue de l'Exemple, 30000 Nîmes", "LEGAL_PHONE": "+33 6 00 00 00 00", "LEGAL_SIRET": "12345678900012", "LEGAL_RCS_CITY": "Nîmes"}.items():
        monkeypatch.setattr(config, nom, valeur)
    texte = contract_service.terms_text()
    for article in ("L. 215-1 :", "L. 215-1-1 :", "L. 215-2 :", "L. 215-3 :", "L. 241-3 :"):
        assert article in texte.replace("\u00a0", " ")
    assert "les sommes dues sont productives d’intérêts au taux légal" in texte
    assert "À l’attention de Camille Exemple EI, 1 rue de l'Exemple, 30000 Nîmes, support@veilix.fr" in texte
    assert "{" not in texte


def test_un_pack_offert_sans_exemplaire_annonce_ses_vrais_droits_puis_son_numero(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, offre="pack", statut="trialing")
    passer(db)
    [message] = recus(emails, CONFIRMATION)
    assert "100 alias" in message["text"]
    assert "alias illimités" not in message["text"]
    assert "Votre exemplaire et les avantages du Pack vous sont attribués au premier paiement" in message["text"]
    stripe.abonnements["sub_a"]["status"] = "active"
    stripe.facture_payee("sub_a", intention="pi_premier")
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert "n° 1 sur 100" in recus(emails, CONFIRMATION)[-1]["text"]
    assert len(recus(emails, CONFIRMATION)) == 2


def test_une_resiliation_connue_seulement_apres_la_fin_est_confirmee(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    passer(db)
    fin = int(time.time()) - 30
    stripe.abonnements["sub_a"] |= {"cancel_at": fin, "ended_at": fin}
    resilier(client, stripe, "sub_a", identifiant, client_stripe)
    passer(db)
    [message] = recus(emails, RESILIATION)
    assert "Votre contrat est terminé" in message["text"]


def test_supprimer_son_compte_confirme_la_fin_du_contrat(client, db, lance, stripe, emails):
    from tests.conftest import entetes

    cle, _, _ = client_abonne(client, db, stripe)
    passer(db)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    [message] = recus(emails, RESILIATION)
    assert "Votre compte et vos alias ont été supprimés" in message["text"]
    assert "fonctionnent de nouveau" not in message["text"]


def test_une_panne_d_envoi_n_empeche_pas_de_supprimer_son_compte(client, db, lance, stripe, emails, monkeypatch):
    from tests.conftest import entetes

    cle, identifiant, _ = client_abonne(client, db, stripe)

    def panne(*_, **__):
        raise contract_service.email_service.SendError("refus")

    monkeypatch.setattr(contract_service.email_service, "send_cancellation", panne)
    assert client.delete("/key/me", headers=entetes(cle)).status_code == 204
    assert compte_de_numero(db, identifiant) is None


def test_le_rappel_est_refait_quand_le_prix_a_venir_change(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, offre="pack")
    abonnement = stripe.abonnements["sub_a"]
    fin = int(time.time()) + 60 * 86400
    abonnement["items"]["data"][0].update({"price": {"id": PRIX["pro_annuel"]}, "current_period_end": fin})
    abonnement["metadata"][billing_service.PACK_UNTIL_MARK] = str(fin)
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    abonnement["items"]["data"][0]["price"] = {"id": PRIX["pack"]}
    abonnement["metadata"].pop(billing_service.PACK_UNTIL_MARK)
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    passer(db)
    rappels = [message["text"].replace("\u00a0", " ") for message in recus(emails, RAPPEL)]
    assert len(rappels) == 2
    assert "36,00 €" in rappels[0] and "49,00 €" in rappels[1]


def test_une_confirmation_partie_apres_la_resiliation_n_annonce_pas_de_renouvellement(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    texte = recus(emails, CONFIRMATION)[0]["text"]
    assert "se renouvelle automatiquement" not in texte
    assert "Prochain renouvellement" not in texte
    assert "il prend fin le" in texte


def test_la_resiliation_ne_depend_pas_du_prix(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = client_abonne(client, db, stripe, offre="pack")
    passer(db)
    fin = int(time.time()) + 60 * 86400
    abonnement = stripe.abonnements["sub_a"]
    abonnement["items"]["data"][0].update({"price": {"id": PRIX["pro_annuel"]}, "current_period_end": fin})
    abonnement["metadata"][billing_service.PACK_UNTIL_MARK] = str(fin)
    abonnement["cancel_at_period_end"] = True
    stripe.prix[PRIX["pack"]]["active"] = False
    billing_service._PRICE_CACHE.clear()
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    passer(db)
    assert len(recus(emails, RESILIATION)) == 1


def test_un_client_impaye_deja_resilie_le_voit(client, db, lance, stripe):
    from tests.conftest import entetes

    cle, identifiant, client_stripe = client_abonne(client, db, stripe)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "unpaid")
    etat = client.get("/billing/changement", headers=entetes(cle)).json()
    assert etat["resumes"] is True
    assert etat["target"] is None


@pytest.mark.parametrize("statut", ["canceled", "incomplete_expired"])
def test_un_abonnement_termine_ouvre_l_espace_habituel(client, db, lance, stripe, statut):
    from tests.conftest import entetes

    cle, identifiant, _ = client_abonne(client, db, stripe)
    compte_de_numero(db, identifiant).subscription_status = statut
    db.commit()
    assert client.post("/billing/portal", headers=entetes(cle), json={"cancel": True}).status_code == 200
    demandes = [donnees for _, chemin, donnees in stripe.appels if chemin == "billing_portal/sessions"]
    assert len(demandes) == 1 and "flow_data[type]" not in demandes[0]


def test_aucun_rappel_n_est_meme_prepare_pour_un_abonnement_resilie(client, db, lance, stripe, emails):
    _, identifiant, client_stripe = annuel(client, db, stripe, 60)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "active")
    assert contract_service.note_renewals(db, maintenant()) == 0


def test_le_cadre_du_rappel_neutralise_toute_balise():
    from app.services import email_service

    texte, html = email_service._framed("Avant <b>", "Le <img src=x> & demain", "Après <i>")
    assert "Le <img src=x> & demain" in texte
    assert "&lt;img src=x&gt; &amp; demain" in html and "<img" not in html
    assert "<b>" not in html and "<i>" not in html
