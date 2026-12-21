from email.utils import format_datetime, parsedate_to_datetime
from datetime import datetime, timedelta, timezone

from tests.outils_email import ADRESSE_REELLE, creer_alias
from tests.test_structure_transfert import base, livrer


def test_date_d_origine_conservee(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    envoi = datetime(2026, 12, 20, 23, 50, tzinfo=timezone(timedelta(hours=1)))
    message["Date"] = format_datetime(envoi)
    message.set_content("Bonjour")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert parsedate_to_datetime(recu["Date"]) == envoi


def test_date_dans_le_futur_remplacee(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message["Date"] = format_datetime(datetime.now(timezone.utc) + timedelta(days=30))
    message.set_content("Bonjour")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    moment = parsedate_to_datetime(recu["Date"]).replace(tzinfo=timezone.utc)
    assert moment <= datetime.now(timezone.utc) + timedelta(minutes=1)


def test_mail_seulement_html_recoit_un_texte(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("<html><body><h1>Votre facture</h1><p>Montant&nbsp;: 12 €</p></body></html>", subtype="html")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    texte = recu.get_body(("plain",)).get_content()
    assert "Votre facture" in texte
    assert "Montant" in texte
    assert "<p>" not in texte


def test_pied_de_page_avant_la_fin_du_html(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Bonjour")
    message.add_alternative("<html><body><p>Bonjour</p></body></html>", subtype="html")
    livrer(alias["alias_email"], message)
    html = envois.envoyes_a(ADRESSE_REELLE)[-1].message.get_body(("html",)).get_content()
    assert html.rstrip().endswith("</body></html>")
    assert html.index("Reçu par Veilix") < html.index("</body>")


def test_au_dela_de_dix_pieces_un_avis_est_ajoute(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Les photos")
    for numero in range(23):
        message.add_attachment(f"photo {numero}".encode(), maintype="text", subtype="plain", filename=f"note{numero}.txt")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert len(list(recu.iter_attachments())) == 10
    assert "13 pièce(s) jointe(s) non transférée(s) : un message transféré en contient au plus 10" in recu.get_body(("plain",)).get_content()
