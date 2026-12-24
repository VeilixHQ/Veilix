import time
from datetime import timedelta

import pytest

from app.models.access_code import AccessCode
from app.models.alias import Alias
from app.models.billing_notice import BillingNotice
from app.services import beta_service, contract_service, email_service
from tests.outils_paiement import abonner, changer_statut, inscrire_sans_code
from tests.test_contrat_par_email import maintenant, passer, recus
from tests.test_facturation_durcie import lance

__all__ = ["lance"]

PREMIER = "Votre première adresse prend une minute"


def en_essai(client, db, stripe, jours_restants, statut="trialing"):
    cle = inscrire_sans_code(client, contact="essai@example.com")
    identifiant, client_stripe = abonner(client, db, stripe, cle, "sub_a", statut=statut)
    abonnement = stripe.abonnements["sub_a"]
    abonnement["items"]["data"][0]["current_period_end"] = int(time.time()) + int(jours_restants * 86400)
    abonnement["start_date"] = int(time.time())
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, statut)
    return identifiant, client_stripe


def ajouter_alias(db, identifiant, transferes=0, bloques=0):
    db.add(Alias(key_id=identifiant, alias_email=f"a{identifiant}@alias.veilix-tests.fr", destination_email="x", email_hmac="h", forwarded_count=transferes, blocked_count=bloques))
    db.commit()


def fins(emails):
    return [message for message in emails if message["subject"].startswith("Votre essai se termine le")]


@pytest.mark.parametrize("jours, attendus", [(13.5, 0), (12.9, 1), (10.5, 1), (9.5, 0)])
def test_un_seul_rappel_pour_creer_le_premier_alias(client, db, lance, stripe, emails, jours, attendus):
    en_essai(client, db, stripe, jours)
    passer(db)
    passer(db)
    assert len(recus(emails, PREMIER)) == attendus


def test_pas_de_rappel_quand_un_alias_existe_deja(client, db, lance, stripe, emails):
    identifiant, _ = en_essai(client, db, stripe, 12)
    ajouter_alias(db, identifiant)
    passer(db)
    assert recus(emails, PREMIER) == []


def test_un_testeur_de_la_beta_privee_ne_recoit_pas_le_rappel_du_premier_alias(client, db, lance, stripe, emails):
    identifiant, _ = en_essai(client, db, stripe, 12)
    instant = beta_service.now_utc()
    db.add(AccessCode(code_hash="d" * 64, phase="private", status="used", key_id=identifiant, created_at=instant, expires_at=instant))
    db.commit()
    passer(db)
    assert recus(emails, PREMIER) == []


def test_un_alias_cree_avant_l_envoi_annule_le_rappel(client, db, lance, stripe, emails):
    identifiant, _ = en_essai(client, db, stripe, 12)
    assert contract_service.note_trials(db, maintenant()) == 1
    ajouter_alias(db, identifiant)
    contract_service.send_notices(db, maintenant())
    assert recus(emails, PREMIER) == []
    assert db.query(BillingNotice).filter(BillingNotice.kind == contract_service.FIRST_ALIAS).count() == 0


@pytest.mark.parametrize("jours, attendus", [(8, 0), (6.9, 1), (2, 1), (0.5, 0)])
def test_la_fin_de_l_essai_est_annoncee_une_fois(client, db, lance, stripe, emails, jours, attendus):
    identifiant, _ = en_essai(client, db, stripe, jours)
    ajouter_alias(db, identifiant, 1, 4)
    passer(db)
    passer(db, maintenant() + timedelta(hours=2))
    assert len(fins(emails)) == attendus


def test_l_annonce_donne_le_montant_les_compteurs_et_le_lien_pour_arreter(client, db, lance, stripe, emails):
    identifiant, _ = en_essai(client, db, stripe, 6)
    ajouter_alias(db, identifiant, 1, 4)
    passer(db)
    [message] = fins(emails)
    texte = message["text"].replace("\u00a0", " ")
    francais, _, anglais = texte.partition("\n\n--\n\n")
    assert message["to"] == "essai@example.com"
    assert "1 message et en ont bloqué 4" in francais and "4,50 € par mois" in francais
    assert "1 message and blocked 4" in anglais and "€4.50 per month" in anglais
    assert francais.count("/settings?onglet=abonnement") == 1 and anglais.count("/settings?onglet=abonnement") == 1


def test_un_essai_deja_resilie_n_est_pas_relance(client, db, lance, stripe, emails):
    identifiant, client_stripe = en_essai(client, db, stripe, 6)
    stripe.abonnements["sub_a"]["cancel_at_period_end"] = True
    changer_statut(client, stripe, "sub_a", identifiant, client_stripe, "trialing")
    passer(db)
    assert fins(emails) == []


def test_un_abonne_payant_ne_recoit_aucun_message_d_essai(client, db, lance, stripe, emails):
    en_essai(client, db, stripe, 6, statut="active")
    passer(db)
    assert fins(emails) == [] and recus(emails, PREMIER) == []


def test_les_rappels_d_essai_n_empechent_pas_la_confirmation_du_contrat(client, db, lance, stripe, emails):
    en_essai(client, db, stripe, 12)
    passer(db)
    assert len(recus(emails, "Confirmation de votre abonnement Veilix")) == 1


def test_premier_alias_bilingue(emails):
    email_service.send_first_alias("essai@example.com")
    francais, separateur, anglais = emails[0]["text"].partition("\n\n--\n\n")
    assert separateur and "/dashboard" in francais and "/dashboard" in anglais


@pytest.mark.parametrize("transferes, francais, anglais", [(0, "transféré 0 message et", "forwarded 0 messages and"), (1, "transféré 1 message et", "forwarded 1 message and"), (2, "transféré 2 messages et", "forwarded 2 messages and")])
def test_les_compteurs_s_accordent_dans_chaque_langue(client, db, lance, stripe, emails, transferes, francais, anglais):
    identifiant, _ = en_essai(client, db, stripe, 6)
    ajouter_alias(db, identifiant, transferes, 3)
    passer(db)
    [message] = fins(emails)
    assert francais in message["text"] and anglais in message["text"]
