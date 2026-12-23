from datetime import datetime, timedelta
from email.message import EmailMessage
from email import policy

import pytest
from fastapi import HTTPException
from sqlalchemy import inspect

from app.models.alias import Alias
from app.models.relay_copy import RelayCopy
from tests.conftest import migrations_rejouees_depuis
from tests.outils_stalwart import (
    ADRESSE_REELLE,
    AUTHSERV_ID,
    RESULTATS_NEUTRES,
    RESULTATS_OK,
    avis_de_non_remise,
    livrer,
    livraison,
    message_brut,
)
from tests.test_stalwart import ACCEPTE, DIFFERE, alias, client_stalwart, domaine_systeme, smtp, stalwart

PDF = ("facture.pdf", b"%PDF-1.4 contenu", "application/pdf")
SEPT_Z = ("archive.7z", b"7z\xbc\xaf\x27\x1c" + bytes(64), "application/x-7z-compressed")
SUJET_AVIS = "Un message pour votre alias Veilix n'a pas pu être remis"


def _transferer(smtp, alias, pieces=None, message_id=None):
    brut = message_brut(alias["alias_email"], pieces=pieces, message_id=message_id)
    return livrer(smtp, livraison(alias["alias_email"], brut))


def _refus_du_relais(remise, statut="5.6.0", rapporteur=AUTHSERV_ID, enveloppe=None, message_id=None):
    dsn = avis_de_non_remise(
        enveloppe or remise.expediteur,
        remise.destinataires[0],
        remise.message["From"],
        statut=statut,
        mta_rapporteur=rapporteur,
        message_id=message_id or remise.message["Message-ID"],
    )
    return livraison(enveloppe or remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)


def _copies(db):
    db.expire_all()
    return db.query(RelayCopy).all()


def _non_remis(db, alias):
    db.expire_all()
    return db.query(Alias).filter(Alias.id == alias["id"]).one().undelivered_count


def _avis(faux):
    return [remise for remise in faux.remises if remise.message["Subject"] == SUJET_AVIS]


def _mime(*parties, enveloppe=None):
    message = EmailMessage(policy=policy.SMTP)
    message["From"] = "a@example.com"
    message["To"] = "b@example.com"
    message["Message-ID"] = "<essai@example.com>"
    message.set_content("Bonjour")
    for contenu, type_mime, nom in parties:
        principal, _, secondaire = type_mime.partition("/")
        message.add_attachment(contenu, maintype=principal, subtype=secondaire, filename=nom)
    return message.as_bytes()


def test_formats_acceptes_par_le_relais():
    from app.services import relay_service

    assert relay_service.relay_accepts(message_brut(ADRESSE_REELLE))
    assert relay_service.relay_accepts(_mime((b"%PDF", "application/pdf", "a.pdf"), (b"\x89PNG", "image/png", "b.png")))
    docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert relay_service.relay_accepts(_mime((b"PK", docx, "c.docx")))


@pytest.mark.parametrize("type_mime", [
    "application/x-7z-compressed",
    "application/zip",
    "application/json",
    "application/octet-stream",
    "video/mp4",
    "text/markdown",
    "application/pgp-signature",
])
def test_formats_refuses_par_le_relais(type_mime):
    from app.services import relay_service

    assert not relay_service.relay_accepts(_mime((b"contenu", type_mime, "piece")))


def test_message_pgp_mime_confie_a_l_envoi_direct():
    from app.services import relay_service

    brut = (
        b"From: a@example.com\r\nTo: b@example.com\r\nMIME-Version: 1.0\r\n"
        b'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="b"\r\n\r\n'
        b"--b\r\nContent-Type: application/pgp-encrypted\r\n\r\nVersion: 1\r\n"
        b"--b\r\nContent-Type: application/octet-stream\r\n\r\n-----BEGIN PGP MESSAGE-----\r\n"
        b"--b--\r\n"
    )
    assert not relay_service.relay_accepts(brut)


def test_message_joint_accepte_sans_inspection_de_son_contenu():
    from app.services import relay_service

    interne = _mime((b"binaire", "application/octet-stream", "x.bin"))
    externe = EmailMessage(policy=policy.SMTP)
    externe["From"] = "a@example.com"
    externe.set_content("Voir le message joint")
    externe.add_attachment(interne, maintype="message", subtype="rfc822")
    assert relay_service.relay_accepts(externe.as_bytes())


def test_message_illisible_confie_a_l_envoi_direct():
    from app.services import relay_service

    assert relay_service.relay_accepts(b"") is True
    assert not relay_service.relay_accepts(b"Content-Type: multipart/mixed; boundary=x\r\n\r\n--x\r\nContent-Type: application/zip\r\n\r\nPK\r\n--x--\r\n")


def test_format_accepte_relaye_avec_copie_chiffree(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("bounces+")
    [copie] = _copies(db)
    assert b"Facture" not in copie.payload and b"%PDF" not in copie.payload
    assert copie.expires_at - datetime.utcnow() <= timedelta(minutes=10)
    assert copie.expires_at - datetime.utcnow() > timedelta(minutes=9)


@pytest.mark.parametrize("piece", [SEPT_Z, ("donnees.json", b"{}", "application/json"), ("video.mp4", bytes(32), "video/mp4")])
def test_format_refuse_envoye_directement_sans_copie(client_stalwart, stalwart, alias, smtp, db, piece):
    assert _transferer(smtp, alias, pieces=[piece]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+")
    assert remise.destinataires == [ADRESSE_REELLE]
    assert piece[0] in remise.pieces()
    assert _copies(db) == []


def test_courriel_du_service_relaye_sans_copie(client_stalwart, stalwart, db):
    from app.services import email_service

    email_service.send_beta_reactivated("carole@example.com")
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("bounces+")
    assert _copies(db) == []


def test_courriel_du_service_jamais_envoye_directement(client_stalwart, stalwart, db, domaine_systeme, monkeypatch):
    from app.services import relay_service

    monkeypatch.setattr(relay_service, "relay_accepts", lambda mime: False)
    from app.services import email_service

    email_service.send_beta_reactivated("carole@example.com")
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("bounces+")


def test_panne_du_relais_supprime_la_copie(client_stalwart, stalwart, alias, smtp, db):
    import smtplib

    stalwart.pannes.append(smtplib.SMTPServerDisconnected("coupure"))
    assert _transferer(smtp, alias, pieces=[PDF], message_id="<panne-relais@exemple.org>").code == DIFFERE
    assert _copies(db) == []


def test_refus_de_format_renvoye_par_l_envoi_direct(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    requete = _refus_du_relais(remise)
    assert livrer(smtp, requete).code == ACCEPTE
    [renvoi] = stalwart.remises
    assert renvoi.expediteur.startswith("direct+")
    assert renvoi.destinataires == [ADRESSE_REELLE]
    assert renvoi.brut == remise.brut
    assert _copies(db) == []
    assert _non_remis(db, alias) == 0
    assert livrer(smtp, requete).code == ACCEPTE
    assert len(stalwart.remises) == 1


def test_renvoi_direct_d_un_transfert_compte_sur_son_alias(client_stalwart, stalwart, alias, smtp, db, monkeypatch):
    from app.services import stalwart_service

    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    assert remise.message["From"].addresses[0].addr_spec.startswith("reply+")
    stalwart.vider()
    comptes = []
    reserver = stalwart_service._direct_reservations
    monkeypatch.setattr(stalwart_service, "_direct_reservations", lambda origine, boite: comptes.append(origine) or reserver(origine, boite))
    assert livrer(smtp, _refus_du_relais(remise)).code == ACCEPTE
    [renvoi] = stalwart.remises
    assert renvoi.expediteur.startswith("direct+")
    assert comptes == [alias["alias_email"]]


def test_renvoi_direct_differe_si_la_limite_est_atteinte(client_stalwart, stalwart, alias, smtp, db, monkeypatch):
    from app.core import config

    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 0)
    requete = _refus_du_relais(remise)
    assert livrer(smtp, requete).code == DIFFERE
    assert stalwart.remises == []
    assert len(_copies(db)) == 1
    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 300)
    assert livrer(smtp, requete).code == ACCEPTE
    [renvoi] = stalwart.remises
    assert renvoi.expediteur.startswith("direct+")


def test_copie_expiree_previent_le_titulaire(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    db.query(RelayCopy).update({RelayCopy.expires_at: datetime.utcnow() - timedelta(seconds=1)})
    db.commit()
    assert livrer(smtp, _refus_du_relais(remise)).code == ACCEPTE
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert avis.message["Subject"] == SUJET_AVIS
    assert alias["alias_email"] in avis.texte()
    assert "could not be delivered" in avis.texte()
    assert _non_remis(db, alias) == 1
    assert _copies(db) == []


def test_avis_au_titulaire_plafonne(client_stalwart, stalwart, alias, smtp, db):
    for numero in range(7):
        _transferer(smtp, alias, pieces=[PDF], message_id=f"<plafond-{numero}@exemple.org>")
        [remise] = stalwart.remises[-1:]
        db.query(RelayCopy).delete()
        db.commit()
        livrer(smtp, _refus_du_relais(remise))
    assert len(_avis(stalwart)) == 5
    assert _non_remis(db, alias) == 7


def test_refus_d_une_reponse_renvoye_par_l_envoi_direct(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", pieces=[PDF])
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats))
    [reponse] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _refus_du_relais(reponse)).code == ACCEPTE
    [renvoi] = stalwart.remises
    assert renvoi.expediteur.startswith("direct+")
    assert renvoi.destinataires == ["jean.dupont@exemple.org"]


def test_refus_d_une_reponse_sans_copie_previent_le_titulaire(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture")
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats))
    [reponse] = stalwart.remises
    stalwart.vider()
    db.query(RelayCopy).delete()
    db.commit()
    assert livrer(smtp, _refus_du_relais(reponse)).code == ACCEPTE
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert "n'a pas pu être remise" in avis.texte()
    assert _non_remis(db, alias) == 0


def test_refus_falsifie_jamais_renvoye(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    local, _, domaine = remise.expediteur.partition("@")
    falsifie = f"{local[:-4]}{'0000' if not local.endswith('0000') else '1111'}@{domaine}"
    assert livrer(smtp, _refus_du_relais(remise, enveloppe=falsifie)).code == ACCEPTE
    assert stalwart.remises == []
    assert len(_copies(db)) == 1


def test_refus_d_un_autre_serveur_jamais_contourne(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _refus_du_relais(remise, rapporteur="mx.exemple.net")).code == ACCEPTE
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")] == []


@pytest.mark.parametrize("statut", ["5.7.1", "5.7.26", "5.1.1"])
def test_refus_hors_format_jamais_contourne(client_stalwart, stalwart, alias, smtp, db, statut):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _refus_du_relais(remise, statut=statut)).code == ACCEPTE
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")] == []


@pytest.mark.parametrize("statut", ["5.7.1", "5.7.26", "5.3.4", "5.0.0"])
def test_refus_hors_format_previent_le_titulaire(client_stalwart, stalwart, alias, smtp, db, statut):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    requete = _refus_du_relais(remise, statut=statut)
    assert livrer(smtp, requete).code == ACCEPTE
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert avis.message["Subject"] == SUJET_AVIS
    assert alias["alias_email"] in avis.texte()
    assert _non_remis(db, alias) == 1
    assert _copies(db) == []
    assert livrer(smtp, requete).code == ACCEPTE
    assert len(stalwart.remises) == 1
    assert _non_remis(db, alias) == 1


def test_refus_hors_format_d_une_reponse_previent_le_titulaire(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", pieces=[PDF])
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats))
    [reponse] = stalwart.remises
    stalwart.vider()
    avant = len(_copies(db))
    assert livrer(smtp, _refus_du_relais(reponse, statut="5.7.1")).code == ACCEPTE
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert "n'a pas pu être remise" in avis.texte()
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")] == []
    assert len(_copies(db)) == avant - 1


def test_refus_d_adresse_par_le_relais_sans_avis_de_contenu(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _refus_du_relais(remise, statut="5.1.1")).code == ACCEPTE
    assert _avis(stalwart) == []


def test_refus_d_un_envoi_direct_jamais_renvoye(client_stalwart, stalwart, alias, smtp, db):
    _transferer(smtp, alias, pieces=[SEPT_Z])
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+")
    stalwart.vider()
    assert livrer(smtp, _refus_du_relais(remise)).code == ACCEPTE
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")] == []


def test_envoi_direct_differe_au_dela_de_la_limite(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 1)
    assert _transferer(smtp, alias, pieces=[SEPT_Z], message_id="<direct-1@exemple.org>").code == ACCEPTE
    assert _transferer(smtp, alias, pieces=[SEPT_Z], message_id="<direct-2@exemple.org>").code == DIFFERE
    assert len(stalwart.remises) == 1


@pytest.mark.parametrize("nom", ["outil.exe", "facture.pdf.exe", "script.JS", "installeur.msi ", "image.iso"])
def test_piece_jointe_de_format_bloque_retiree(client_stalwart, stalwart, alias, smtp, nom):
    assert _transferer(smtp, alias, pieces=[(nom, b"MZ" + bytes(40), "application/octet-stream"), PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    assert list(remise.pieces()) == ["facture.pdf"]
    assert "format est bloqué" in remise.texte() and "blocked by mail providers" in remise.texte()
    assert nom.strip() in remise.texte()
    assert "format est bloqué" in remise.html()


@pytest.mark.parametrize("nom", ["exe", ".exe", "rapport.pdf", "notes.txt"])
def test_piece_jointe_ordinaire_conservee(nom):
    from app.services import inbound_service

    assert not inbound_service._blocked_format(nom)


def test_nom_de_piece_bloquee_echappe_dans_le_html(client_stalwart, stalwart, alias, smtp):
    _transferer(smtp, alias, pieces=[("<img src=x onerror=y>.exe", b"MZ", "application/octet-stream")])
    [remise] = stalwart.remises
    assert "<img" not in remise.html()
    assert "&lt;img src=x onerror=y&gt;.exe" in remise.html()


def test_copie_chiffree_liee_a_son_usage(db):
    from app.core import envelope

    scelle = envelope.seal_service_bytes(db, "relay_copies.payload:a", b"contenu secret")
    db.commit()
    assert b"contenu secret" not in scelle
    assert envelope.unseal_service_bytes(db, "relay_copies.payload:a", scelle) == b"contenu secret"
    with pytest.raises(HTTPException):
        envelope.unseal_service_bytes(db, "relay_copies.payload:b", scelle)
    with pytest.raises(HTTPException):
        envelope.unseal_service_bytes(db, "relay_copies.payload:a", scelle[:-1] + bytes([scelle[-1] ^ 1]))


def test_copies_expirees_purgees(db):
    from app.services import relay_service

    maintenant = datetime.utcnow()
    db.add(RelayCopy(lookup_hash="a" * 64, payload=b"x", expires_at=maintenant - timedelta(minutes=1)))
    db.add(RelayCopy(lookup_hash="b" * 64, payload=b"x", expires_at=maintenant + timedelta(minutes=5)))
    db.commit()
    assert relay_service.purge_expired() == 1
    assert [copie.lookup_hash for copie in _copies(db)] == ["b" * 64]


def test_copie_introuvable_sans_message_id(db):
    from app.services import relay_service

    assert relay_service.keep(b"From: a@example.com\r\n\r\nBonjour\r\n", ADRESSE_REELLE) is None
    assert relay_service.find(db, "", ADRESSE_REELLE) is None
    assert _copies(db) == []


def test_compteur_de_non_remis_expose(client_stalwart, stalwart, alias, smtp, db):
    from tests.conftest import entetes

    db.query(Alias).filter(Alias.id == alias["id"]).update({Alias.undelivered_count: 3})
    db.commit()
    reponse = client_stalwart.get("/alias", headers=entetes(alias["cle"]))
    assert reponse.status_code == 200
    [ligne] = [a for a in reponse.json() if a["id"] == alias["id"]]
    assert ligne["undelivered_count"] == 3


def test_migration_des_copies_de_secours(db):
    from app.db.session import engine

    db.close()
    with migrations_rejouees_depuis("0036_spam_probable"):
        inspecteur = inspect(engine)
        assert "relay_copies" not in inspecteur.get_table_names()
        assert "undelivered_count" not in [c["name"] for c in inspecteur.get_columns("aliases")]
    inspecteur = inspect(engine)
    assert "relay_copies" in inspecteur.get_table_names()
    assert "undelivered_count" in [c["name"] for c in inspecteur.get_columns("aliases")]


def test_statut_des_avis_de_non_remise_journalise_sans_adresse(client_stalwart, stalwart, alias, smtp, caplog):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    stalwart.vider()
    with caplog.at_level("WARNING", logger="veilix.stalwart"):
        livrer(smtp, _refus_du_relais(remise, statut="5.7.509", rapporteur="mx.exemple.net"))
        livrer(smtp, _refus_du_relais(remise, statut="5.alice@example.com", rapporteur="mx.exemple.net", message_id="<autre@exemple.org>"))
    journal = caplog.text
    assert "5.7.509, relais" in journal
    assert "statut illisible" in journal
    assert "example.com" not in journal and alias["alias_email"] not in journal


def test_diagnostic_des_avis_journalise_sans_adresse_ni_ip():
    from app.services import stalwart_service

    brut = "smtp; 550 5.5.0 Requested action not taken: mailbox unavailable for <alice@example.com> from [203.0.113.7] and 2001:db8::1 (S2017062302)é"
    masque = stalwart_service._masked_diagnostic(brut)
    assert "alice" not in masque and "example.com" not in masque
    assert "203.0.113.7" not in masque and "2001:db8" not in masque
    assert "550 5.5.0 Requested action not taken: mailbox unavailable" in masque and "(S2017062302)" in masque
    assert len(stalwart_service._masked_diagnostic("x" * 500)) == 200
    assert stalwart_service._masked_diagnostic("") == "sans diagnostic"


def test_diagnostic_present_dans_le_journal(client_stalwart, stalwart, alias, smtp, caplog):
    _transferer(smtp, alias, pieces=[PDF])
    [remise] = stalwart.remises
    with caplog.at_level("WARNING", logger="veilix.stalwart"):
        livrer(smtp, _refus_du_relais(remise, statut="5.7.509", rapporteur="mx.exemple.net"))
    assert "550 5.7.509 utilisateur inconnu" in caplog.text


@pytest.mark.parametrize("brut, attendu, interdits", [
    ("smtp; 550 5.5.0 Requested action not taken: mailbox unavailable (S2017062302). [AM4PEPF00025F98.EURPRD83.prod.outlook.com 2026-12-15T17:00:39]", "mailbox unavailable (S2017062302)", ["outlook.com"]),
    ("smtp; 550 5.7.1 alice@example.com rejected from 192.0.2.10 and 2001:db8::1 via mx.exemple.net", "5.7.1 <adresse> rejected from <ip> and <ip> via <hôte>", ["alice", "192.0.2", "2001:db8", "exemple.net"]),
    ("", "sans diagnostic", []),
])
def test_diagnostic_des_avis_masque_les_adresses(brut, attendu, interdits):
    from email.message import Message

    from app.services import stalwart_service

    bloc = Message()
    if brut:
        bloc["Diagnostic-Code"] = brut
    texte = stalwart_service._diagnostic(bloc)
    assert attendu in texte
    assert len(texte) <= stalwart_service.DIAGNOSTIC_LENGTH
    for interdit in interdits:
        assert interdit not in texte


MICROSOFT = "camille@outlook.fr"


def _alias_vers(client_stalwart, stalwart, destination):
    from tests.outils_stalwart import creer_alias

    return creer_alias(client_stalwart, stalwart, destination=destination)


@pytest.mark.parametrize("destination", [MICROSOFT, "Camille@Hotmail.com", "camille@live.fr", "camille@msn.com"])
def test_boites_microsoft_servies_en_direct(client_stalwart, stalwart, smtp, db, destination):
    alias = _alias_vers(client_stalwart, stalwart, destination)
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+")
    assert remise.destinataires == [destination.lower()]
    assert "facture.pdf" in remise.pieces()
    assert _copies(db) == []


def test_domaine_heberge_chez_outlook_grand_public_servi_en_direct(client_stalwart, stalwart, smtp, mx_hors_ligne):
    mx_hors_ligne["famille-martin.fr"] = ["eur.olc.protection.outlook.com"]
    alias = _alias_vers(client_stalwart, stalwart, "camille@famille-martin.fr")
    _transferer(smtp, alias)
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+")


@pytest.mark.parametrize("serveurs", [["exemple-pro-fr.mail.protection.outlook.com"], ["mx.exemple.net"], [], None])
def test_autres_destinataires_restent_sur_le_relais(client_stalwart, stalwart, smtp, monkeypatch, serveurs):
    from app.services import relay_service

    monkeypatch.setattr(relay_service, "_mx", lambda domaine: serveurs if domaine == "exemple-pro.fr" else [])
    alias = _alias_vers(client_stalwart, stalwart, "camille@exemple-pro.fr")
    _transferer(smtp, alias)
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("bounces+")


def test_serveurs_de_reception_mis_en_cache(monkeypatch):
    from app.services import relay_service

    appels = []
    monkeypatch.setattr(relay_service, "_mx", lambda domaine: appels.append(domaine) or ["eur.olc.protection.outlook.com"])
    assert relay_service.prefers_direct("a@famille.fr")
    assert relay_service.prefers_direct("b@famille.fr")
    assert appels == ["famille.fr"]
    assert not relay_service.prefers_direct("sans-domaine")
    assert not relay_service.prefers_direct("@famille.fr")
    assert appels == ["famille.fr"]


def test_reponse_vers_une_boite_microsoft_envoyee_en_direct(client_stalwart, stalwart, alias, smtp):
    brut = message_brut(alias["alias_email"], expediteur="Jean <jean@outlook.com>")
    livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_OK.replace("exemple.org", "outlook.com").replace("jean.dupont", "jean")))
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    reponse = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture")
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    livrer(smtp, livraison(adresse_de_reponse, reponse, resultats=resultats))
    [envoi] = stalwart.remises
    assert envoi.destinataires == ["jean@outlook.com"]
    assert envoi.expediteur.startswith("direct+")


def test_courriel_du_service_vers_microsoft_envoye_en_direct_depuis_son_domaine(client_stalwart, stalwart, db, domaine_systeme):
    from app.services import email_service, recipient_service
    from tests.test_stalwart import DOMAINE_SYSTEME

    email_service.send_beta_reactivated(MICROSOFT)
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+") and remise.expediteur.endswith(f"@{DOMAINE_SYSTEME}")
    assert recipient_service.decide(db, remise.expediteur).accept


def test_rebond_d_un_courriel_du_service_envoye_en_direct_traite(client_stalwart, stalwart, smtp, db, domaine_systeme):
    from app.models.delivery import DestinationHealth
    from app.services import email_service

    email_service.send_beta_reactivated(MICROSOFT)
    [remise] = stalwart.remises
    stalwart.vider()
    dsn = avis_de_non_remise(remise.expediteur, MICROSOFT, remise.message["From"])
    assert livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    db.expire_all()
    [sante] = db.query(DestinationHealth).all()
    assert sante.state == "suspended" and sante.reason == "hard_bounce"


def test_adresse_de_reponse_rattachee_a_son_alias(client_stalwart, stalwart, alias, smtp, db):
    from app.services import delivery_service, reply_service

    _transferer(smtp, alias)
    [remise] = stalwart.remises
    reponse = remise.message["Reply-To"]
    assert delivery_service.origin_alias(db, reponse).alias_email == alias["alias_email"]
    assert delivery_service.origin_alias(db, f"reply+{'0' * 32}@{reply_service.REPLY_DOMAIN}") is None
    assert delivery_service.origin_alias(db, f"reply+{'0' * 32}@ailleurs.example") is None
    assert delivery_service.origin_alias(db, "") is None
