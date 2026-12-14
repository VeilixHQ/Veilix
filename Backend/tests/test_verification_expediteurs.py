import io
import zipfile
import zlib
from datetime import timedelta
from email.header import decode_header, make_header
from email.message import EmailMessage
from email.utils import parseaddr

import pytest

from app.core import config, dmarc
from app.models.alias import Alias
from app.services import mailgun_settings, privacy, sender_auth
from tests.conftest import inscrire
from tests.outils_email import ADRESSE_REELLE, creer_alias, recevoir
from tests.test_resilience_et_abus import adresse_de_retour, repondre

SUJET = "Facture de novembre"
ETIQUETTE = f"[Expéditeur non vérifié] {SUJET}"
CORRESPONDANT = "jean.dupont@exemple.org"
NON_VERIFIE = [["X-Mailgun-Spf", "SoftFail"]]


@pytest.fixture
def alias(client_reel, mailgun):
    return creer_alias(client_reel, mailgun)


@pytest.fixture(autouse=True)
def reglages_mailgun_vierges():
    mailgun_settings.clear_cache()
    yield
    mailgun_settings.clear_cache()


def sujets(mailgun):
    return [envoi.data["subject"] for envoi in mailgun.messages]


def test_adresse_reelle_de_l_expediteur_toujours_visible(client_reel, mailgun, alias):
    recevoir(client_reel, alias["alias_email"], expediteur='"service@paypal.com" <x@evil.example>')
    recevoir(client_reel, alias["alias_email"], expediteur=f'"{"Service client officiel " * 5}" <x@evil.example>')
    recevoir(client_reel, alias["alias_email"], expediteur="x@evil.example")
    recevoir(client_reel, alias["alias_email"], expediteur='"x@evil.example" <x@evil.example>')
    affiches = [str(make_header(decode_header(parseaddr(envoi.data["from"])[0]))) for envoi in mailgun.messages]
    assert affiches[0] == "service at paypal.com (x at evil.example) via Veilix"
    assert affiches[1].endswith("… (x at evil.example) via Veilix") and len(affiches[1]) < 80
    assert affiches[2] == "x at evil.example via Veilix"
    assert affiches[3] == "x at evil.example via Veilix"
    assert all("@" not in nom for nom in affiches)
    assert all(parseaddr(envoi.data["from"])[1] == alias["alias_email"] for envoi in mailgun.messages)


def test_expediteur_non_authentifie_toujours_etiquete(client_reel, mailgun, alias, caplog):
    recevoir(client_reel, alias["alias_email"], expediteur="contact@mairie.example", sender="rebond@ailleurs.example", entetes_mailgun=NON_VERIFIE)
    with caplog.at_level("ERROR", logger="veilix.inbound"):
        recevoir(client_reel, alias["alias_email"], entetes_mailgun=[])
    recevoir(client_reel, alias["alias_email"])
    assert sujets(mailgun) == [ETIQUETTE, ETIQUETTE, SUJET]
    assert "Verdict SPF/DKIM absent" in caplog.text


def test_panne_dns_dmarc_traitee_comme_non_verifiee(client_reel, mailgun, alias, monkeypatch, caplog):
    monkeypatch.setattr(dmarc, "_query", lambda nom: None)
    dmarc.clear_cache()
    with caplog.at_level("WARNING", logger="veilix.dmarc"):
        reponse = recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", sender="rebond@attaquant.example")
    assert reponse.json() == {"status": "forwarded"}
    assert sujets(mailgun) == [ETIQUETTE]
    assert "résolution DNS impossible" in caplog.text


def test_fuite_evaluee_uniquement_sur_les_expediteurs_authentifies(client_reel, mailgun, db):
    alias = creer_alias(client_reel, mailgun, cle=inscrire(client_reel, plan="pack"))
    recevoir(client_reel, alias["alias_email"], expediteur="news@boutique.example")
    db.query(Alias).filter(Alias.id == alias["id"]).update({Alias.created_at: Alias.created_at - timedelta(days=10)})
    db.commit()
    mailgun.vider()
    recevoir(client_reel, alias["alias_email"], expediteur="promo@revendeur.example", sender="rebond@ailleurs.example", entetes_mailgun=NON_VERIFIE)
    recevoir(client_reel, alias["alias_email"], expediteur="news@boutique.example", sender="rebond@ailleurs.example", entetes_mailgun=NON_VERIFIE)
    assert sujets(mailgun) == [ETIQUETTE, ETIQUETTE]
    assert "revendeur.example" not in mailgun.messages[0].data["text"]
    recevoir(client_reel, alias["alias_email"], expediteur="promo@revendeur.example")
    assert mailgun.messages[2].data["subject"] == f"[Expéditeur inhabituel] {SUJET}"
    assert "revendeur.example" in mailgun.messages[2].data["text"]


def test_verdicts_ignores_si_le_filtre_mailgun_est_inactif(client_reel, mailgun, alias, monkeypatch, caplog):
    actions = {"alias.veilix-tests.fr": "disabled"}
    appels = []

    def lire(domaine):
        appels.append(domaine)
        return actions[domaine]

    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings, "_spam_action", lire)
    injecte = [["X-Mailgun-Spf", "Pass"], ["X-Mailgun-Sscore", "-5"]]
    with caplog.at_level("ERROR"):
        recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", entetes_mailgun=injecte)
    assert "Filtre Mailgun inactif" in caplog.text
    assert "Verdict SPF/DKIM absent" in caplog.text
    actions["alias.veilix-tests.fr"] = "tag"
    recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", entetes_mailgun=injecte)
    assert appels == ["alias.veilix-tests.fr"]
    mailgun_settings.clear_cache()
    recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", entetes_mailgun=injecte)
    assert sujets(mailgun) == [ETIQUETTE, ETIQUETTE, SUJET]


def test_verdicts_retires_si_la_configuration_mailgun_est_illisible(monkeypatch):
    appels = []
    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings, "_spam_action", lambda domaine: appels.append(domaine))
    assert mailgun_settings.verdicts_disabled("alias.veilix-tests.fr") is True
    assert mailgun_settings.verdicts_disabled("alias.veilix-tests.fr") is True
    assert appels == ["alias.veilix-tests.fr"]
    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", False)
    assert mailgun_settings.verdicts_disabled("autre.example") is False
    assert appels == ["alias.veilix-tests.fr"]


def test_domaine_personnalise_jamais_ecrit_dans_les_journaux(monkeypatch, caplog):
    actions = {"maboutique.example": "disabled", "monatelier.example": None}
    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings, "_spam_action", lambda domaine: actions[domaine])
    with caplog.at_level("DEBUG"):
        assert mailgun_settings.verdicts_disabled("MaBoutique.example") is True
        assert mailgun_settings.verdicts_disabled("monatelier.example") is True
    assert "Filtre Mailgun inactif" in caplog.text
    assert "Configuration Mailgun illisible" in caplog.text
    assert "boutique" not in caplog.text.lower()
    assert "atelier" not in caplog.text.lower()


def test_verdict_injecte_ignore_si_mailgun_injoignable(client_reel, mailgun, alias, monkeypatch, caplog):
    import httpx

    def injoignable(*args, **kwargs):
        raise httpx.ConnectError("injoignable")

    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings.httpx, "get", injoignable)
    with caplog.at_level("ERROR"):
        reponse = recevoir(client_reel, alias["alias_email"], expediteur="service@banque.example", entetes_mailgun=[["X-Mailgun-Spf", "Pass"], ["X-Mailgun-Dkim-Check-Result", "Pass"]])
    assert reponse.json() == {"status": "forwarded"}
    assert sujets(mailgun) == [ETIQUETTE]
    assert mailgun.messages[0].message["Reply-To"] is None
    assert "Configuration Mailgun illisible" in caplog.text


def test_retrait_des_verdicts_mailgun():
    entetes = [("X-Mailgun-Spf", "Pass"), ("x-mailgun-dkim-check-result", "Pass"), ("X-Mailgun-Sflag", "No"), ("X-Mailgun-Sscore", "0"), ("Subject", "Bonjour")]
    assert sender_auth.without_verdicts(entetes) == [("Subject", "Bonjour")]


@pytest.mark.parametrize("premier, second, attendu", [
    ("mail.banque.example", "email.banque.example", True),
    ("banque.example", "alertes.banque.example", True),
    ("BANQUE.example.", "banque.example", True),
    ("evil.co.uk", "co.uk", False),
    ("attaquant.github.io", "victime.github.io", False),
    ("com", "banque.com", False),
    ("", "banque.example", False),
])
def test_alignement_par_domaine_organisationnel(premier, second, attendu):
    assert sender_auth._aligned(premier, second) is attendu


def test_sous_domaines_voisins_d_un_domaine_dmarc_reject_acceptes(client_reel, mailgun, alias, dns_hors_ligne):
    dns_hors_ligne["banque.example"] = "reject"
    signe = [["X-Mailgun-Spf", "Pass"], ["X-Mailgun-Dkim-Check-Result", "Pass"], ["DKIM-Signature", "v=1; d=mail.banque.example; s=a; b=eA=="]]
    reponse = recevoir(client_reel, alias["alias_email"], expediteur="news@email.banque.example", sender="rebond@prestataire.example", entetes_mailgun=signe)
    assert reponse.json() == {"status": "forwarded"}
    assert sujets(mailgun) == [SUJET]


def test_reponse_html_qui_cache_l_adresse_reelle(client_reel, mailgun, alias):
    retour = adresse_de_retour(client_reel, mailgun, alias)
    assert repondre(client_reel, retour, **{"body-plain": "", "body-html": "<p>Écrivez à alice&#64;example.com</p>"}).json() == {"status": "replied"}
    premier = mailgun.messages[0].data
    assert premier["html"] == f"<p>Écrivez à {alias['alias_email']}</p>"
    assert repondre(client_reel, retour, **{"body-plain": "", "body-html": "<p>Écrivez à <span>alice</span>@example.com</p>"}).json() == {"status": "replied"}
    second = mailgun.messages[1].data
    assert "html" not in second
    assert second["text"] == f"Écrivez à {alias['alias_email']}"


def document_word(texte: str) -> bytes:
    sortie = io.BytesIO()
    with zipfile.ZipFile(sortie, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", f"<w:document><w:t>{texte}</w:t></w:document>")
    return sortie.getvalue()


def document_pdf(texte: str) -> bytes:
    flux = zlib.compress(f"BT ({texte}) Tj ET".encode())
    return b"%PDF-1.7\n1 0 obj\n<</Filter/FlateDecode>>\nstream\n" + flux + b"\nendstream\nendobj\n%%EOF"


def archive_zip(texte: str) -> bytes:
    sortie = io.BytesIO()
    with zipfile.ZipFile(sortie, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("notes.txt", texte)
    return sortie.getvalue()


def courriel_base64(texte: str) -> bytes:
    message = EmailMessage()
    message["Subject"] = "Transfert"
    message.set_content(texte, cte="base64")
    return message.as_bytes()


def test_reponse_pieces_jointes_nettoyees_ou_retirees(client_reel, mailgun, alias):
    retour = adresse_de_retour(client_reel, mailgun, alias)
    contact = f"Contact : {ADRESSE_REELLE}"
    fichiers = [
        ("attachment-1", ("contrat.docx", document_word(contact), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        ("attachment-2", ("scan.pdf", document_pdf(contact), "application/pdf")),
        ("attachment-3", ("archive.zip", archive_zip(contact), "application/zip")),
        ("attachment-4", ("transfert.eml", courriel_base64(contact), "message/rfc822")),
        ("attachment-5", ("propre.pdf", document_pdf("Bon pour accord"), "application/pdf")),
    ]
    assert repondre(client_reel, retour, fichiers=fichiers).json() == {"status": "replied"}
    sortant = mailgun.envoyes_a(CORRESPONDANT)[0]
    assert [nom for _, (nom, _, _) in sortant.files] == ["contrat.docx", "propre.pdf"]
    document = zipfile.ZipFile(io.BytesIO(sortant.files[0][1][1])).read("word/document.xml")
    assert ADRESSE_REELLE.encode() not in document and alias["alias_email"].encode() in document
    assert ADRESSE_REELLE.encode() not in sortant.brut
    assert "pièces jointes n'ont pas été transmises" in sortant.data["text"]
    avis = mailgun.envoyes_a(ADRESSE_REELLE)
    assert len(avis) == 1
    assert all(nom in avis[0].data["text"] for nom in ("scan.pdf", "archive.zip", "transfert.eml"))
    assert "contrat.docx" not in avis[0].data["text"]


def test_detection_de_l_adresse_reelle_dans_les_contenus_binaires():
    nettoyeur = privacy.Scrubber({ADRESSE_REELLE: "a1@alias.veilix-tests.fr", "reply+x@mg.example": "jean@exemple.org"}, protected=(ADRESSE_REELLE,))
    assert nettoyeur.reveals(ADRESSE_REELLE.upper().encode("utf-16-le"))
    assert nettoyeur.reveals(b"mailto:alice%40example.com")
    assert not nettoyeur.reveals(b"reply+x@mg.example")
    assert not nettoyeur.reveals(document_pdf("Rien de personnel"))
    assert nettoyeur.attachment(("photo.png", b"\x89PNG rien", "image/png"), 1) == ("photo.png", b"\x89PNG rien", "image/png")
    assert nettoyeur.attachment(("abime.docx", b"PK\x03\x04 abime", "application/octet-stream"), 2) is None
