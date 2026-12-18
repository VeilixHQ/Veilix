from datetime import datetime

import pytest

from app.services import email_service

MOMENT = datetime(2027, 7, 1, 10, 0)
LIEN = "https://app.veilix.test/lien"

ENVOIS = {
    "code_prive": (lambda a: email_service.send_beta_code(a, "private", "VEILIX-PRIV-AAAAA-BBBBB", LIEN, MOMENT), ["VEILIX-PRIV-AAAAA-BBBBB", "1er juillet 2027 à 12:00", "1 July 2027 at 12:00"]),
    "code_public": (lambda a: email_service.send_beta_code(a, "public", "VEILIX-PUB-AAAAA-BBBBB", LIEN, MOMENT), ["Launch pack"]),
    "liste_beta": (lambda a: email_service.send_beta_waitlist(a, "private", 3), ["position 3", "number 3"]),
    "code_expire": (lambda a: email_service.send_beta_code_expired(a, LIEN), []),
    "echeance": (lambda a: email_service.send_feedback_due(a, MOMENT, LIEN, False), ["1er juillet 2027 à 12:00", "1 July 2027 at 12:00"]),
    "echeance_finale": (lambda a: email_service.send_feedback_due(a, MOMENT, LIEN, True), ["final feedback"]),
    "rappel": (lambda a: email_service.send_feedback_reminder(a, MOMENT, LIEN), ["1 July 2027 at 12:00"]),
    "suspension": (lambda a: email_service.send_beta_suspended(a, LIEN), []),
    "reactivation": (lambda a: email_service.send_beta_reactivated(a), ["active again"]),
    "cloture_privee": (lambda a: email_service.send_beta_closing(a, "private", MOMENT), ["1er juillet 2027", "on 1 July 2027"]),
    "cloture_sans_date": (lambda a: email_service.send_beta_closing(a, "public", None), ["prochainement", "soon"]),
    "liste_lancement": (lambda a: email_service.send_launch_waitlist(a, MOMENT, LIEN), ["le 1er juillet 2027", "on 1 July 2027"]),
    "confirmation_liste_lancement": (lambda a: email_service.send_launch_confirm(a, LIEN), ["7 jours", "7 days"]),
    "ouverture": (lambda a: email_service.send_launch_open(a, LIEN, False), ["open to everyone"]),
    "ouverture_beta": (lambda a: email_service.send_launch_open(a, LIEN, True), ["public beta is open"]),
    "paiement": (lambda a: email_service.send_payment_required(a, LIEN, 90), ["90 jours", "90 days"]),
    "cle_renouvelee": (lambda a: email_service.send_key_rotated(a, MOMENT), ["1er juillet 2027 à 12:00", "1 July 2027 at 12:00", "support@veilix.fr"]),
}


@pytest.mark.parametrize("nom", sorted(ENVOIS))
def test_e_mails_de_la_beta_et_du_lancement_en_francais_et_en_anglais(emails, nom):
    envoi, attendus = ENVOIS[nom]
    envoi("testeur@example.com")
    [message] = emails
    francais, separateur, anglais = message["text"].partition("\n\n--\n\n")
    assert separateur, message["text"]
    assert francais.startswith("Bonjour,") and anglais.startswith("Hello,")
    for attendu in attendus:
        assert attendu in message["text"]
    if LIEN in francais:
        assert LIEN in anglais


def test_avis_de_remboursement_du_pack_bilingue(emails):
    email_service.send_pack_sold_out("acheteur@example.com", LIEN)
    francais, separateur, anglais = emails[0]["text"].partition("\n\n--\n\n")
    assert separateur and "rembours" in francais and "refunded" in anglais and LIEN in anglais
