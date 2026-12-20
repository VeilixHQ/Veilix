import io
import zipfile
import zlib
from datetime import timedelta
from email.header import decode_header, make_header
from email import message_from_bytes
from email.message import EmailMessage
from email.policy import compat32
from email.utils import parseaddr

import pytest

from app.core import dmarc
from app.models.alias import Alias
from app.services import privacy, sender_auth
from tests.conftest import inscrire
from tests.outils_email import ADRESSE_REELLE, creer_alias, recevoir
from tests.test_resilience_et_abus import adresse_de_retour, repondre

SUJET = "Facture de novembre"
ETIQUETTE = f"[Expéditeur non vérifié] {SUJET}"
CORRESPONDANT = "jean.dupont@exemple.org"
NON_VERIFIE = [["Verdict-Spf", "SoftFail"]]


@pytest.fixture
def alias(client_reel, envois):
    return creer_alias(client_reel, envois)


def sujets(envois):
    return [envoi.data["subject"] for envoi in envois.messages]


def test_adresse_reelle_de_l_expediteur_toujours_visible(client_reel, envois, alias):
    recevoir(client_reel, alias["alias_email"], expediteur='"service@paypal.com" <x@evil.example>')
    recevoir(client_reel, alias["alias_email"], expediteur=f'"{"Service client officiel " * 5}" <x@evil.example>')
    recevoir(client_reel, alias["alias_email"], expediteur="x@evil.example")
    recevoir(client_reel, alias["alias_email"], expediteur='"x@evil.example" <x@evil.example>')
    bruts = [message_from_bytes(envoi.brut, policy=compat32)["From"] for envoi in envois.messages]
    deplies = [" ".join(brut.split()) for brut in bruts]
    affiches = [str(make_header(decode_header(entete))).rsplit("<", 1)[0].strip().strip('"') for entete in deplies]
    assert affiches[0] == "service at paypal.com (x at evil.example) via Veilix"
    assert affiches[1].endswith("… (x at evil.example) via Veilix") and len(affiches[1]) < 80
    assert affiches[2] == "x at evil.example via Veilix"
    assert affiches[3] == "x at evil.example via Veilix"
    assert all("@" not in nom for nom in affiches)
    assert all(parseaddr(envoi.data["from"])[1] == envoi.data.get("h:Reply-To", alias["alias_email"]) for envoi in envois.messages)


def test_expediteur_non_authentifie_toujours_etiquete(client_reel, envois, alias, caplog):
    recevoir(client_reel, alias["alias_email"], expediteur="contact@mairie.example", sender="rebond@ailleurs.example", en_tetes=NON_VERIFIE)
    with caplog.at_level("ERROR", logger="veilix.inbound"):
        recevoir(client_reel, alias["alias_email"], en_tetes=[])
    recevoir(client_reel, alias["alias_email"])
    assert sujets(envois) == [ETIQUETTE, ETIQUETTE, SUJET]
    assert "Verdict SPF/DKIM absent" in caplog.text


def test_panne_dns_dmarc_traitee_comme_non_verifiee(client_reel, envois, alias, monkeypatch, caplog):
    monkeypatch.setattr(dmarc, "_query", lambda nom: None)
    dmarc.clear_cache()
    with caplog.at_level("WARNING", logger="veilix.dmarc"):
        reponse = recevoir(client_reel, alias["alias_email"], expediteur="securite@banque.example", sender="rebond@attaquant.example")
    assert reponse.json() == {"status": "forwarded"}
    assert sujets(envois) == [ETIQUETTE]
    assert "résolution DNS impossible" in caplog.text


def test_fuite_evaluee_uniquement_sur_les_expediteurs_authentifies(client_reel, envois, db):
    alias = creer_alias(client_reel, envois, cle=inscrire(client_reel, plan="pack"))
    recevoir(client_reel, alias["alias_email"], expediteur="news@boutique.example")
    db.query(Alias).filter(Alias.id == alias["id"]).update({Alias.created_at: Alias.created_at - timedelta(days=10)})
    db.commit()
    envois.vider()
    recevoir(client_reel, alias["alias_email"], expediteur="promo@revendeur.example", sender="rebond@ailleurs.example", en_tetes=NON_VERIFIE)
    recevoir(client_reel, alias["alias_email"], expediteur="news@boutique.example", sender="rebond@ailleurs.example", en_tetes=NON_VERIFIE)
    assert sujets(envois) == [ETIQUETTE, ETIQUETTE]
    assert "revendeur.example" not in envois.messages[0].data["text"]
    recevoir(client_reel, alias["alias_email"], expediteur="promo@revendeur.example")
    assert envois.messages[2].data["subject"] == f"[Expéditeur inhabituel] {SUJET}"
    assert "revendeur.example" in envois.messages[2].data["text"]


def test_retrait_des_verdicts_internes():
    entetes = [("X-Veilix-Spf", "Pass"), ("x-veilix-dkim", "Pass"), ("X-Veilix-Spam-Flag", "No"), ("X-Veilix-Spam-Score", "0"), ("Subject", "Bonjour")]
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


def test_sous_domaines_voisins_d_un_domaine_dmarc_reject_acceptes(client_reel, envois, alias, dns_hors_ligne):
    dns_hors_ligne["banque.example"] = "reject"
    signe = [["Verdict-Spf", "Pass"], ["Verdict-Dkim", "Pass"], ["DKIM-Signature", "v=1; d=mail.banque.example; s=a; b=eA=="]]
    reponse = recevoir(client_reel, alias["alias_email"], expediteur="news@email.banque.example", sender="rebond@prestataire.example", en_tetes=signe)
    assert reponse.json() == {"status": "forwarded"}
    assert sujets(envois) == [SUJET]


def test_reponse_html_qui_cache_l_adresse_reelle(client_reel, envois, alias):
    retour = adresse_de_retour(client_reel, envois, alias)
    assert repondre(client_reel, retour, **{"body-plain": "", "body-html": "<p>Écrivez à alice&#64;example.com</p>"}).json() == {"status": "replied"}
    premier = envois.messages[0].data
    assert premier["html"].rstrip() == f"<p>Écrivez à {alias['alias_email']}</p>"
    assert repondre(client_reel, retour, **{"body-plain": "", "body-html": "<p>Écrivez à <span>alice</span>@example.com</p>"}).json() == {"status": "replied"}
    second = envois.messages[1].data
    assert "html" not in second
    assert second["text"].rstrip() == f"Écrivez à {alias['alias_email']}"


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


def test_reponse_pieces_jointes_nettoyees_ou_retirees(client_reel, envois, alias):
    retour = adresse_de_retour(client_reel, envois, alias)
    contact = f"Contact : {ADRESSE_REELLE}"
    fichiers = [
        ("attachment-1", ("contrat.docx", document_word(contact), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
        ("attachment-2", ("scan.pdf", document_pdf(contact), "application/pdf")),
        ("attachment-3", ("archive.zip", archive_zip(contact), "application/zip")),
        ("attachment-4", ("transfert.eml", courriel_base64(contact), "message/rfc822")),
        ("attachment-5", ("propre.pdf", document_pdf("Bon pour accord"), "application/pdf")),
    ]
    assert repondre(client_reel, retour, fichiers=fichiers).json() == {"status": "replied"}
    sortant = envois.envoyes_a(CORRESPONDANT)[0]
    assert [nom for _, (nom, _, _) in sortant.files] == ["contrat.docx", "propre.pdf"]
    document = zipfile.ZipFile(io.BytesIO(sortant.files[0][1][1])).read("word/document.xml")
    assert ADRESSE_REELLE.encode() not in document and alias["alias_email"].encode() in document
    assert ADRESSE_REELLE.encode() not in sortant.brut
    assert "pièces jointes n'ont pas été transmises" in sortant.data["text"]
    avis = envois.envoyes_a(ADRESSE_REELLE)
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


def test_adresse_de_reponse_dans_l_expediteur_seulement_si_verifie(client_reel, envois, alias):
    recevoir(client_reel, alias["alias_email"], expediteur="contact@mairie.example", sender="rebond@ailleurs.example", en_tetes=NON_VERIFIE)
    recevoir(client_reel, alias["alias_email"])
    non_verifie, verifie = envois.messages
    assert parseaddr(non_verifie.data["from"])[1] == alias["alias_email"] and "h:Reply-To" not in non_verifie.data
    assert verifie.data["h:Reply-To"].startswith("reply+")
    assert parseaddr(verifie.data["from"])[1] == verifie.data["h:Reply-To"]
