from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import make_msgid

from app.services import mime_service
from tests.outils_email import ADRESSE_REELLE, CORRESPONDANT, creer_alias
from tests.outils_stalwart import livraison

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
INVITATION = "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:reunion-1\r\nORGANIZER;CN=Jean:mailto:jean.dupont@exemple.org\r\nSUMMARY:Point projet\r\nDTSTART:20270105T090000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"


def livrer(destinataire: str, message: EmailMessage) -> dict:
    from app.db.session import SessionLocal
    from app.services import smtp_inbound, stalwart_service

    requete = livraison(destinataire, message.as_bytes(policy=policy.SMTP), enveloppe="jean.dupont@exemple.org")
    delivery = stalwart_service.parse_delivery(requete.enveloppe, requete.destinataires, requete.brut)
    with SessionLocal() as db:
        return smtp_inbound._process_recipient(db, delivery, requete.destinataires[0])


def base(destinataire: str, sujet: str = "Point projet") -> EmailMessage:
    message = EmailMessage()
    message["From"] = CORRESPONDANT
    message["To"] = destinataire
    message["Subject"] = sujet
    message["Message-ID"] = make_msgid(domain="exemple.org")
    return message


def test_image_integree_reste_dans_le_corps(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Bonjour")
    message.add_alternative('<html><body><p>Bonjour</p><img src="cid:logo123@exemple.org"></body></html>', subtype="html")
    message.get_body(("html",)).add_related(PNG, maintype="image", subtype="png", cid="<logo123@exemple.org>", filename="logo.png")
    assert livrer(alias["alias_email"], message) == {"status": "forwarded"}
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    related = [partie for partie in recu.walk() if partie.get_content_type() == "multipart/related"]
    assert len(related) == 1
    images = [partie for partie in related[0].iter_parts() if partie.get_content_type() == "image/png"]
    assert [partie["Content-ID"] for partie in images] == ["<logo123@exemple.org>"]
    assert list(recu.iter_attachments()) == []


def test_image_non_referencee_reste_une_piece_jointe(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Bonjour")
    message.add_alternative("<p>Bonjour</p>", subtype="html")
    message.get_body(("html",)).add_related(PNG, maintype="image", subtype="png", cid="<orphelin@exemple.org>", filename="photo.png")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert [partie.get_filename() for partie in recu.iter_attachments()] == ["photo.png"]


def test_invitation_garde_une_partie_agenda_pour_repondre(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Invitation : Point projet")
    message.add_alternative(INVITATION, subtype="calendar", params={"method": "REQUEST"})
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    agendas = [partie for partie in recu.walk() if partie.get_content_type() == "text/calendar" and not partie.get_filename()]
    assert len(agendas) == 1
    assert agendas[0].get_param("method") == "REQUEST"
    contenu = agendas[0].get_content()
    assert "jean.dupont@exemple.org" not in contenu
    assert "ORGANIZER;CN=Jean:mailto:reply+" in contenu
    assert [partie.get_filename() for partie in recu.iter_attachments()] == ["piece-1.ics"]


def test_piece_jointe_sans_nom_recoit_une_extension(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Voici le document")
    message.add_attachment(b"%PDF-1.4 contenu", maintype="application", subtype="pdf")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert [partie.get_filename() for partie in recu.iter_attachments()] == ["piece-1.pdf"]


def test_message_pgp_transmis_intact(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    armure = "-----BEGIN PGP MESSAGE-----\r\n\r\nhQEMA0123456789abcdefghijklmnopqrstuvwxyz\r\n=abcd\r\n-----END PGP MESSAGE-----\r\n"
    brut = (
        f"From: {CORRESPONDANT}\r\nTo: {alias['alias_email']}\r\nSubject: Confidentiel\r\nMessage-ID: <pgp-1@exemple.org>\r\nMIME-Version: 1.0\r\n"
        'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="frontiere"\r\n\r\n'
        "--frontiere\r\nContent-Type: application/pgp-encrypted\r\n\r\nVersion: 1\r\n\r\n"
        f'--frontiere\r\nContent-Type: application/octet-stream; name="encrypted.asc"\r\n\r\n{armure}\r\n--frontiere--\r\n'
    ).encode()
    message = message_from_bytes(brut, policy=policy.default)
    assert livrer(alias["alias_email"], message) == {"status": "forwarded"}
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert recu.get_content_type() == "multipart/encrypted"
    assert recu.get_param("protocol") == "application/pgp-encrypted"
    parties = list(recu.iter_parts())
    assert [partie.get_content_type() for partie in parties] == ["application/pgp-encrypted", "application/octet-stream"]
    assert "hQEMA0123456789abcdefghijklmnopqrstuvwxyz" in parties[1].get_payload()
    assert recu["Reply-To"].startswith("reply+")


def test_les_reponses_restent_dans_le_meme_fil(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    premier = base(alias["alias_email"])
    premier.set_content("Bonjour")
    livrer(alias["alias_email"], premier)
    transfert = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    retour = str(transfert["Reply-To"])

    reponse = EmailMessage()
    reponse["From"] = ADRESSE_REELLE
    reponse["To"] = retour
    reponse["Subject"] = "Re: Point projet"
    reponse["Message-ID"] = "<CAperso123@mail.fournisseur-perso.fr>"
    reponse["In-Reply-To"] = str(transfert["Message-ID"])
    reponse["References"] = str(transfert["Message-ID"])
    reponse.set_content("Merci")
    from app.db.session import SessionLocal
    from app.services import smtp_inbound, stalwart_service

    requete = livraison(retour, reponse.as_bytes(policy=policy.SMTP), enveloppe=ADRESSE_REELLE, resultats="dkim=pass header.d=example.com header.s=s1; spf=pass smtp.mailfrom=alice@example.com; dmarc=pass header.from=example.com")
    delivery = stalwart_service.parse_delivery(requete.enveloppe, requete.destinataires, requete.brut)
    with SessionLocal() as db:
        assert smtp_inbound._process_recipient(db, delivery, retour) == {"status": "replied"}
    envoyee = envois.envoyes_a("jean.dupont@exemple.org")[-1]
    assert str(envoyee.message["In-Reply-To"]) == str(premier["Message-ID"])
    assert str(envoyee.message["References"]) == str(premier["Message-ID"])
    assert not envoyee.contient("fournisseur-perso")

    suite = base(alias["alias_email"], "Re: Point projet")
    suite["In-Reply-To"] = str(envoyee.message["Message-ID"])
    suite.set_content("Parfait")
    livrer(alias["alias_email"], suite)
    deuxieme = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert str(deuxieme["In-Reply-To"]) == "<CAperso123@mail.fournisseur-perso.fr>"
    assert str(transfert["Message-ID"]) in str(deuxieme["References"]).split()


def test_avis_veilix_place_en_haut_du_html():
    from app.services import inbound_service

    donnees = {"text": "Bonjour", "html": "<html><body class=\"x\"><p>Bonjour</p></body></html>"}
    inbound_service._with_notice(donnees, "Avis")
    assert donnees["html"] == "<html><body class=\"x\"><p>Avis</p><p>Bonjour</p></body></html>"


def test_nom_de_repli_selon_le_type():
    assert mime_service.fallback_name(2, "image/jpeg") == "piece-2.jpg"
    assert mime_service.fallback_name(3, "text/calendar") == "piece-3.ics"
    assert mime_service.fallback_name(4, "application/octet-stream") == "piece-4"


def test_faux_message_chiffre_avec_executable_n_est_pas_transmis_tel_quel(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    brut = (
        f"From: {CORRESPONDANT}\r\nTo: {alias['alias_email']}\r\nSubject: Facture\r\nMessage-ID: <pgp-2@exemple.org>\r\nMIME-Version: 1.0\r\n"
        'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="frontiere"\r\n\r\n'
        "--frontiere\r\nContent-Type: application/pgp-encrypted\r\n\r\nVersion: 1\r\n\r\n"
        '--frontiere\r\nContent-Type: application/octet-stream; name="facture.exe"\r\nContent-Disposition: attachment; filename="facture.exe"\r\n\r\nMZ binaire\r\n--frontiere--\r\n'
    ).encode()
    livrer(alias["alias_email"], message_from_bytes(brut, policy=policy.default))
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert recu.get_content_type() != "multipart/encrypted"
    assert "facture.exe" not in [partie.get_filename() for partie in recu.iter_attachments()]


def test_invitation_d_un_autre_organisateur_sans_boutons_de_reponse(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Invitation")
    message.add_alternative(INVITATION.replace("jean.dupont@exemple.org", "direction@exemple.org"), subtype="calendar", params={"method": "REQUEST"})
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    assert [partie for partie in recu.walk() if partie.get_content_type() == "text/calendar" and not partie.get_filename()] == []
    assert [partie.get_filename() for partie in recu.iter_attachments()] == ["piece-1.ics"]


def test_invitation_gmail_en_double_n_ajoute_pas_de_piece_en_plus(client_reel, envois):
    alias = creer_alias(client_reel, envois)
    message = base(alias["alias_email"])
    message.set_content("Invitation : Point projet")
    message.add_alternative(INVITATION, subtype="calendar", params={"method": "REQUEST"})
    message.add_attachment(INVITATION.encode(), maintype="text", subtype="calendar", filename="invite.ics")
    livrer(alias["alias_email"], message)
    recu = envois.envoyes_a(ADRESSE_REELLE)[-1].message
    agendas = [partie for partie in recu.walk() if partie.get_content_type() == "text/calendar" and not partie.get_filename()]
    assert len(agendas) == 1
    assert agendas[0].get_param("method") == "REQUEST"
    assert [partie.get_filename() for partie in recu.iter_attachments()] == ["invite.ics"]
