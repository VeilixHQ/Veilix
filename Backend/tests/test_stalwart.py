import asyncio
import base64
import bz2
import gzip
import hashlib
import io
import json
import os
import secrets
import smtplib
import subprocess
import sys
import threading
import time
import zipfile
from email.utils import parseaddr
from urllib.parse import quote
from pathlib import Path

import pytest

from app.models.alias import Alias
from app.models.delivery import DestinationHealth
from tests.conftest import entetes
from tests.outils_stalwart import (
    ADRESSE_DE_REBOND,
    ADRESSE_REELLE,
    AUTHSERV_ID,
    CORRESPONDANT,
    DOMAINE_ALIAS,
    RESULTATS_ECHEC,
    RESULTATS_NEUTRES,
    RESULTATS_OK,
    SECRET_RECEPTION,
    SMTP_REEL,
    FauxStalwart,
    avis_de_non_remise,
    creer_alias,
    livrer,
    message_brut,
    refus_destinataire,
    livraison,
)

BACKEND = Path(__file__).resolve().parent.parent
ACCEPTE = 250
DIFFERE = 451
REGLAGES_STALWART = {
    "STALWART_SMTP_HOST": "stalwart",
    "STALWART_SMTP_PORT": 587,
    "STALWART_SMTP_USER": ADRESSE_DE_REBOND,
    "STALWART_SMTP_PASSWORD": "mot-de-passe-de-test",
    "STALWART_INBOUND_SECRET": SECRET_RECEPTION,
    "STALWART_AUTHSERV_ID": AUTHSERV_ID,
    "BOUNCE_ADDRESS": ADRESSE_DE_REBOND,
    "SENDING_DOMAIN": DOMAINE_ALIAS,
    "SYSTEM_DOMAIN": DOMAINE_ALIAS,
}


@pytest.fixture
def stalwart(monkeypatch):
    from app.core import config
    from app.services import stalwart_service

    for nom, valeur in REGLAGES_STALWART.items():
        monkeypatch.setattr(config, nom, valeur)

    faux = FauxStalwart()
    monkeypatch.setattr(stalwart_service.bounded_smtp, "Client", faux.connexion)
    return faux


@pytest.fixture
def client_stalwart(stalwart):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


@pytest.fixture
def smtp(stalwart):
    from app.services import smtp_inbound

    boucle = asyncio.new_event_loop()
    fil = threading.Thread(target=boucle.run_forever, daemon=True)
    fil.start()
    serveur = asyncio.run_coroutine_threadsafe(smtp_inbound.start("127.0.0.1", 0), boucle).result(10)
    yield serveur.sockets[0].getsockname()[1]

    async def fermer():
        serveur.close()
        await serveur.wait_closed()

    asyncio.run_coroutine_threadsafe(fermer(), boucle).result(10)
    boucle.call_soon_threadsafe(boucle.stop)
    fil.join(10)
    boucle.close()


@pytest.fixture
def alias(client_stalwart, stalwart):
    return creer_alias(client_stalwart, stalwart)


def transferer(smtp, alias, **options):
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"]), **options)
    return livrer(smtp, requete)


def statut_alias(db, alias):
    db.expire_all()
    return db.query(Alias).filter(Alias.id == alias["id"]).one().status


def sante(db):
    db.expire_all()
    return db.query(DestinationHealth).one_or_none()


def test_route_http_du_hook_supprimee(client):
    reponse = client.post("/email/inbound/stalwart", content=b"{}", headers={"Content-Type": "application/json", "Authorization": f"Bearer {SECRET_RECEPTION}"})
    assert reponse.status_code in (404, 405)


def test_secret_absent_ou_faux_refuse(client_stalwart, stalwart, alias, smtp):
    requete = livraison(alias["alias_email"])
    assert livrer(smtp, requete, secret=None).code == 530
    assert livrer(smtp, requete, secret="mauvais-secret").code == 535
    assert livrer(smtp, requete, secret=SECRET_RECEPTION + "x").code == 535
    assert stalwart.remises == []


def test_secret_non_configure_refuse_tout(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "STALWART_INBOUND_SECRET", "")
    assert livrer(smtp, livraison(alias["alias_email"]), secret="").code == 535
    assert stalwart.remises == []


def test_message_trop_volumineux_refuse_au_protocole(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MAX_MESSAGE_BYTES", 4096)
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"], texte="x" * 8192))
    assert livrer(smtp, requete).code == 552
    assert livrer(smtp, requete, options=("SIZE=9000",)).code == 552
    assert stalwart.remises == []


def test_taille_annoncee_au_protocole(stalwart, smtp):
    from app.services import smtp_inbound

    with SMTP_REEL("127.0.0.1", smtp, timeout=10) as client:
        client.ehlo("stalwart")
        assert client.has_extn("size") and int(client.esmtp_features["size"]) == smtp_inbound.MAX_MESSAGE_BYTES
        assert client.has_extn("8bitmime") and client.has_extn("smtputf8")
        assert "PLAIN" in client.esmtp_features["auth"].upper()


def test_connexions_simultanees_plafonnees(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MAX_CONNECTIONS", 1)
    with SMTP_REEL("127.0.0.1", smtp, timeout=10) as occupee:
        occupee.ehlo("stalwart")
        with pytest.raises(smtplib.SMTPConnectError) as refus:
            SMTP_REEL("127.0.0.1", smtp, timeout=10)
        assert refus.value.smtp_code == 421
    assert transferer(smtp, alias).code == ACCEPTE
    assert len(stalwart.remises) == 1


def test_memoire_reservee_par_message(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 1_000_000 * smtp_inbound.COST_PER_BYTE)
    with SMTP_REEL("127.0.0.1", smtp, timeout=10) as premier:
        premier.ehlo("stalwart")
        premier.login("stalwart", SECRET_RECEPTION)
        assert premier.mail("jean.dupont@exemple.org", ["SIZE=800000"])[0] == 250
        refus = livrer(smtp, livraison(alias["alias_email"]), options=("SIZE=300000",))
        assert refus.code == 452
        assert livrer(smtp, livraison(alias["alias_email"]), options=("SIZE=100000",)).code == ACCEPTE
        premier.rset()
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id="<seul@exemple.org>")), options=("SIZE=5000000",)).code == ACCEPTE
    assert len(stalwart.remises) == 2


def test_budget_en_memoire_estimee(client_stalwart, stalwart, alias, smtp):
    from app.services import smtp_inbound

    with SMTP_REEL("127.0.0.1", smtp, timeout=10) as premier:
        premier.ehlo("stalwart")
        premier.login("stalwart", SECRET_RECEPTION)
        assert premier.mail("jean.dupont@exemple.org", [f"SIZE={smtp_inbound.MAX_MESSAGE_BYTES}"])[0] == 250
        assert livrer(smtp, livraison(alias["alias_email"]), options=(f"SIZE={8 * 1024 * 1024}",)).code == 452
        assert livrer(smtp, livraison(alias["alias_email"]), options=("SIZE=1048576",)).code == ACCEPTE
        premier.rset()
    assert len(stalwart.remises) == 1


def _lignes_courtes(alias_email: str, nombre: int) -> bytes:
    return f"From: jean.dupont@exemple.org\r\nTo: {alias_email}\r\nSubject: Lignes\r\n\r\n".encode() + b"x\r\n" * nombre


def test_message_trop_complexe_refuse_definitivement(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 5_000_000)
    normal = message_brut(alias["alias_email"], texte=("y" * 76 + "\n") * 4000)
    assert livrer(smtp, livraison(alias["alias_email"], normal)).code == ACCEPTE
    assert livrer(smtp, livraison(alias["alias_email"], _lignes_courtes(alias["alias_email"], 100_000))).code == 552
    assert len(stalwart.remises) == 1


def test_lignes_comptees_dans_le_budget(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 5_000_000)
    with SMTP_REEL("127.0.0.1", smtp, timeout=10) as premier:
        premier.ehlo("stalwart")
        premier.login("stalwart", SECRET_RECEPTION)
        assert premier.mail("jean.dupont@exemple.org", ["SIZE=300000"])[0] == 250
        requete = livraison(alias["alias_email"], _lignes_courtes(alias["alias_email"], 30_000))
        assert livrer(smtp, requete, options=("SIZE=1000",)).code == 452
        premier.rset()
    assert livrer(smtp, requete, options=("SIZE=1000",)).code == ACCEPTE
    assert len(stalwart.remises) == 1


def test_reception_sans_objet_par_ligne(client_stalwart, stalwart, alias, smtp, monkeypatch):
    import tracemalloc

    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 1_000_000)
    requete = livraison(alias["alias_email"], _lignes_courtes(alias["alias_email"], 2_000_000))
    tracemalloc.start()
    try:
        tracemalloc.reset_peak()
        code = livrer(smtp, requete).code
        _, pic = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert code == 552
    assert pic < 64 * 1024 * 1024
    assert stalwart.remises == []


def test_memoire_liberee_apres_coupure(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 1_000_000)
    premier = SMTP_REEL("127.0.0.1", smtp, timeout=10)
    premier.ehlo("stalwart")
    premier.login("stalwart", SECRET_RECEPTION)
    assert premier.mail("jean.dupont@exemple.org", ["SIZE=900000"])[0] == 250
    premier.close()
    for _ in range(50):
        if livrer(smtp, livraison(alias["alias_email"]), options=("SIZE=900000",)).code == ACCEPTE:
            break
        time.sleep(0.1)
    assert len(stalwart.remises) == 1


def test_destinataires_plafonnes(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MAX_RECIPIENTS", 1)
    requete = livraison([alias["alias_email"], f"autre@{DOMAINE_ALIAS}"])
    assert livrer(smtp, requete).code == 452


def test_panne_imprevue_reste_temporaire(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import stalwart_service

    def panne(*args, **kwargs):
        raise RuntimeError("panne")

    monkeypatch.setattr(stalwart_service, "parse_delivery", panne)
    reponse = transferer(smtp, alias)
    assert reponse.code == DIFFERE
    assert stalwart.remises == []


def test_message_8_bits_iso_8859_1_intact(client_stalwart, stalwart, alias, smtp):
    texte = "Café à Noël, déjà prêt ; reçu « ½ » : coût 5 €.".replace("€", "EUR")
    brut = (
        f"From: Jean Dupont <jean.dupont@exemple.org>\r\nTo: {alias['alias_email']}\r\nSubject: Facture\r\n"
        "Message-ID: <latin1@exemple.org>\r\nMIME-Version: 1.0\r\n"
        'Content-Type: multipart/alternative; boundary="b"\r\n\r\n'
        "--b\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"
    ).encode("ascii") + texte.encode("iso-8859-1") + (
        "\r\n--b\r\nContent-Type: text/html; charset=iso-8859-1\r\nContent-Transfer-Encoding: 8bit\r\n\r\n<p>"
    ).encode("ascii") + texte.encode("iso-8859-1") + b"</p>\r\n--b--\r\n"
    assert livrer(smtp, livraison(alias["alias_email"], brut), options=("BODY=8BITMIME",)).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.texte().startswith(texte)
    assert remise.html().startswith(f"<p>{texte}</p>")
    assert "\ufffd" not in remise.texte()


def test_ligne_de_plus_de_1000_caracteres_acceptee(client_stalwart, stalwart, alias, smtp):
    longue = "x" * 200_000
    brut = f"From: jean.dupont@exemple.org\r\nTo: {alias['alias_email']}\r\nSubject: Long\r\nMessage-ID: <long@exemple.org>\r\n\r\n{longue}\r\n".encode()
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    assert longue in remise.texte()


def test_octets_transmis_sans_modification(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import stalwart_service

    recus = []
    origine = stalwart_service.parse_delivery

    def espion(enveloppe, destinataires, brut):
        recus.append(brut)
        return origine(enveloppe, destinataires, brut)

    monkeypatch.setattr(stalwart_service, "parse_delivery", espion)
    requete = livraison(alias["alias_email"], b"From: jean.dupont@exemple.org\r\nTo: x\r\nSubject: \xe9t\xe9\r\n\r\n.point\r\n..deux\r\n.\r\nfin.\r\n\xff\xfe\x80\r\n")
    assert livrer(smtp, requete).code == ACCEPTE
    assert recus == [requete.brut]


def test_relais_alias_actif(client_stalwart, stalwart, alias, smtp):
    pieces = [("facture.pdf", b"%PDF-1.4 contenu", "application/pdf")]
    brut = message_brut(alias["alias_email"], pieces=pieces, entetes_supplementaires=[("X-Mailer", "Logiciel secret 1.0")])
    reponse = livrer(smtp, livraison(alias["alias_email"], brut))
    assert reponse.code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.destinataires == [ADRESSE_REELLE]
    assert stalwart.connexions[-1] == ("stalwart", 587)
    assert stalwart.identifiants[-1] == (ADRESSE_DE_REBOND, "mot-de-passe-de-test")
    local, _, domaine = remise.expediteur.partition("@")
    assert domaine == DOMAINE_ALIAS and local.startswith("bounces+")
    message = remise.message
    assert parseaddr(message["From"]) == ("Jean Dupont (jean.dupont at exemple.org) via Veilix", message["Reply-To"])
    assert message["To"] == ADRESSE_REELLE
    assert message["Subject"] == "Facture de novembre"
    assert message["Reply-To"].startswith("reply+")
    assert message["X-Veilix-Hops"] == "1"
    assert message["Message-ID"] and message["Date"]
    for interdit in ("Received", "Authentication-Results", "X-Mailer", "Return-Path"):
        assert message[interdit] is None
    assert remise.texte().startswith("Bonjour, voici la facture.")
    assert "Désactiver cet alias" in remise.texte()
    assert remise.html().startswith("<p>Bonjour, voici la facture.</p>")
    assert remise.pieces() == {"facture.pdf": b"%PDF-1.4 contenu"}
    assert b"192.0.2.10" not in remise.brut


def test_plusieurs_alias_dans_la_meme_requete(client_stalwart, stalwart, alias, smtp):
    second = creer_alias(client_stalwart, stalwart, destination="bob@example.com", cle=alias["cle"])
    requete = livraison([alias["alias_email"], second["alias_email"]], message_brut(alias["alias_email"]))
    assert livrer(smtp, requete).code == ACCEPTE
    assert sorted(d for remise in stalwart.remises for d in remise.destinataires) == ["alice@example.com", "bob@example.com"]


def test_alias_inconnu_discard(client_stalwart, stalwart, alias, smtp):
    inconnu = f"inconnu@{DOMAINE_ALIAS}"
    reponse = livrer(smtp, livraison(inconnu, message_brut(inconnu)))
    assert reponse.code == ACCEPTE
    assert stalwart.remises == []


def test_doublon_relaye_une_seule_fois(client_stalwart, stalwart, alias, smtp):
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id="<unique-1@exemple.org>"))
    assert livrer(smtp, requete).code == ACCEPTE
    assert livrer(smtp, requete).code == ACCEPTE
    assert len(stalwart.remises) == 1


def test_plafond_reserve_avant_envoi_et_message_differe(client_stalwart, stalwart, alias, monkeypatch, smtp):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    assert transferer(smtp, alias).code == ACCEPTE
    differe = transferer(smtp, alias)
    assert differe.code == DIFFERE
    assert len(stalwart.remises) == 1


def test_panne_temporaire_libere_le_plafond(client_stalwart, stalwart, alias, monkeypatch, smtp):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    stalwart.pannes.append(smtplib.SMTPServerDisconnected("coupure"))
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id="<panne-1@exemple.org>"))
    assert livrer(smtp, requete).code == DIFFERE
    assert livrer(smtp, requete).code == ACCEPTE
    assert len(stalwart.remises) == 1


def test_refus_definitif_abandonne_sans_nouvel_essai(client_stalwart, stalwart, alias, smtp):
    stalwart.pannes.append(refus_destinataire(550))
    requete = livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id="<refus-1@exemple.org>"))
    assert livrer(smtp, requete).code == ACCEPTE
    assert livrer(smtp, requete).code == ACCEPTE
    assert stalwart.remises == []


def test_piece_jointe_refusee_renvoyee_sans_piece(client_stalwart, stalwart, alias, smtp):
    stalwart.pannes.append(smtplib.SMTPDataError(552, b"message trop gros"))
    brut = message_brut(alias["alias_email"], pieces=[("lourd.bin", b"x" * 100, "application/octet-stream")])
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.pieces() == {}
    assert "refusées par le service d'envoi" in remise.texte()


def test_echec_d_authentification_smtp_reste_temporaire(client_stalwart, stalwart, alias, smtp):
    stalwart.pannes.append(smtplib.SMTPAuthenticationError(535, b"identifiants"))
    assert transferer(smtp, alias).code == DIFFERE


def test_faux_authentication_results_ignore(client_stalwart, stalwart, alias, smtp):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; dkim=pass header.d=exemple.org; spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org")]
    brut = message_brut(alias["alias_email"], entetes_supplementaires=injecte)
    reponse = livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_ECHEC))
    assert reponse.code == ACCEPTE
    assert stalwart.remises == []


@pytest.mark.parametrize("injecte", [
    [("X-Veilix-Spf", "Pass"), ("X-Veilix-Dkim", "Pass"), ("X-Veilix-Spam-Flag", "No")],
    [("Verdict-Spf", "Pass"), ("Verdict-Dkim", "Pass"), ("Verdict-Spam", "No")],
])
def test_verdicts_injectes_ignores(client_stalwart, stalwart, alias, smtp, injecte):
    brut = message_brut(alias["alias_email"], entetes_supplementaires=injecte)
    livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_NEUTRES))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


def test_en_tete_de_tete_d_un_autre_serveur_ignore(client_stalwart, stalwart, alias, smtp):
    livrer(smtp, livraison(alias["alias_email"], resultats=RESULTATS_OK, authserv_id="mx.pirate.example"))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")


def test_message_authentifie_garde_la_reponse(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    assert remise.message["Subject"] == "Facture de novembre"
    assert remise.message["Reply-To"].startswith("reply+")


def test_score_de_spam_de_notre_serveur(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias, score_spam="spam, score=6.40")
    assert stalwart.remises == []
    client_stalwart.patch("/preferences", headers=entetes(alias["cle"]), json={"receive_suspected_spam": True})
    livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id="<spam-1@exemple.org>"), score_spam="spam, score=6.40"))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Spam ?] ")
    stalwart.vider()
    brut = message_brut(alias["alias_email"], message_id="<spam-2@exemple.org>")
    livrer(smtp, livraison(alias["alias_email"], brut, score_spam="spam, score=12.00"))
    assert stalwart.remises == []


def _reponse_du_titulaire(smtp, faux, alias, resultats, injecte=None):
    transferer(smtp, alias)
    adresse_de_reponse = faux.remises[-1].message["Reply-To"]
    faux.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", entetes_supplementaires=injecte)
    resultats = resultats.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    return livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats))


def test_reponse_du_titulaire_authentifie_part_depuis_l_alias(client_stalwart, stalwart, alias, smtp):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; spf=fail smtp.mailfrom=alice@example.com; dmarc=fail header.from=example.com")]
    assert _reponse_du_titulaire(smtp, stalwart, alias, RESULTATS_OK, injecte).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.destinataires == ["jean.dupont@exemple.org"]
    assert parseaddr(remise.message["From"])[1] == alias["alias_email"]
    assert ADRESSE_REELLE.encode() not in remise.brut


def test_reponse_reservee_aux_expediteurs_authentifies(client_stalwart, stalwart, alias, smtp):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; spf=pass smtp.mailfrom=alice@example.com; dmarc=pass header.from=example.com")]
    assert _reponse_du_titulaire(smtp, stalwart, alias, RESULTATS_ECHEC, injecte).code == ACCEPTE
    assert stalwart.remises == []


@pytest.mark.parametrize("passerelle", [
    lambda lien: "https://eur01.safelinks.protection.outlook.com/?url=" + quote(lien, safe="") + "&data=05",
    lambda lien: "https://urldefense.com/v3/__" + lien.replace("#", "*23") + "__;Iw!!abc$",
    lambda lien: "https://protect.exemple.net/?u=" + quote(quote(lien, safe=""), safe=""),
])
def test_lien_d_action_reecrit_par_une_passerelle_retire_de_la_reponse(client_stalwart, stalwart, alias, smtp, passerelle):
    transferer(smtp, alias)
    recu = stalwart.remises[-1]
    adresse_de_reponse = recu.message["Reply-To"]
    lien = next(mot for mot in recu.texte().split() if "/action#t=off." in mot)
    jeton = lien.split("#t=", 1)[1]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", texte=f"Merci.\n\n> Désactiver cet alias : {passerelle(lien)}\n", html=None)
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    assert jeton not in reponse.texte()
    assert "Merci." in reponse.texte()


def test_reponse_refusee_sans_verdict(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE)
    livrer(smtp, livraison(adresse_de_reponse, brut, resultats=None))
    assert stalwart.remises == []


def _reponse_avec_piece(smtp, faux, alias, nom, contenu, type_mime):
    transferer(smtp, alias)
    adresse_de_reponse = faux.remises[-1].message["Reply-To"]
    faux.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", html=None, pieces=[(nom, contenu, type_mime)])
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = faux.envoyes_a("jean.dupont@exemple.org")
    return reponse


def _bloc_blinde(titre: str, binaire: bytes) -> bytes:
    return f"-----BEGIN {titre}-----\n\n".encode() + base64.encodebytes(binaire) + f"=AbCd\n-----END {titre}-----\n".encode()


IDENTITE_BINAIRE = b"\x99\x01\x0d\x04" + bytes(range(200)) + b"\xb4\x20Alice Martin <alice@example.com>" + bytes(range(120))


TEXTE_REVELATEUR = b"Bonjour.\n" * 50 + b"Contact : alice@example.com\n"
PIECES_REVELATRICES = {
    "OpenPGP_0x1A2B3C4D5E6F7081.asc": ("application/pgp-keys", _bloc_blinde("PGP PUBLIC KEY BLOCK", IDENTITE_BINAIRE)),
    "alice.crt": ("application/x-x509-user-cert", _bloc_blinde("CERTIFICATE", IDENTITE_BINAIRE)),
    "identite.b64": ("application/octet-stream", base64.b64encode(IDENTITE_BINAIRE)),
    "notes.txt.gz": ("application/gzip", gzip.compress(TEXTE_REVELATEUR)),
    "notes.txt.bz2": ("application/x-bzip2", bz2.compress(TEXTE_REVELATEUR)),
    "cle.asc.gz": ("application/gzip", gzip.compress(_bloc_blinde("PGP PUBLIC KEY BLOCK", IDENTITE_BINAIRE))),
    "double.gz": ("application/gzip", gzip.compress(b"Rien ici.\n") + gzip.compress(TEXTE_REVELATEUR)),
}
PIECES_SANS_ADRESSE = {
    "OpenPGP_0x99.asc": ("application/pgp-keys", _bloc_blinde("PGP PUBLIC KEY BLOCK", bytes(range(256)) * 2)),
    "photo.b64": ("application/octet-stream", base64.encodebytes(bytes(range(256)) * 40)),
    "notes.txt.gz": ("application/gzip", gzip.compress(b"Contact : le service client.\n")),
    "abime.gz": ("application/gzip", gzip.compress(b"Contact : le service client.\n" * 50)[:-12]),
    "faux.bz2": ("application/x-bzip2", b"BZh9" + bytes(range(64))),
}


@pytest.mark.parametrize("nom", sorted(PIECES_REVELATRICES))
def test_reponse_piece_encodee_ou_compressee_revelant_l_adresse_retiree(client_stalwart, stalwart, alias, smtp, nom):
    type_mime, contenu = PIECES_REVELATRICES[nom]
    assert ADRESSE_REELLE.encode() not in contenu
    reponse = _reponse_avec_piece(smtp, stalwart, alias, nom, contenu, type_mime)
    assert reponse.pieces() == {}
    assert "pièces jointes n'ont pas été transmises" in reponse.texte()
    [avis] = stalwart.envoyes_a(ADRESSE_REELLE)
    assert nom in avis.texte()


def _nettoyeur():
    from app.services import privacy

    return privacy.Scrubber({ADRESSE_REELLE: "a1@alias.veilix-tests.fr"})


def _archive_zip(nom: str, contenu: bytes) -> bytes:
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(nom, contenu)
    return tampon.getvalue()


def _message_avec_piece(nom: str, contenu: bytes) -> bytes:
    return message_brut("x@exemple.org", html=None, pieces=[(nom, contenu, "application/octet-stream")])


def _reponse_avec_pieces(smtp, faux, alias, pieces):
    transferer(smtp, alias)
    adresse_de_reponse = faux.remises[-1].message["Reply-To"]
    faux.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", html=None, pieces=pieces)
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = faux.envoyes_a("jean.dupont@exemple.org")
    return reponse


def test_reponse_trop_lourde_jamais_inspectee(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import privacy

    def interdit(*args, **kwargs):
        raise AssertionError("pièce inspectée malgré le plafond d'envoi")

    monkeypatch.setattr(privacy.Scrubber, "attachment", interdit)
    monkeypatch.setattr(privacy.Scrubber, "reveals", interdit)
    pieces = [(f"photo{numero}.jpg", b"\xff\xd8\xff" + os.urandom(8 * 1024 * 1024), "image/jpeg") for numero in range(2)]
    reponse = _reponse_avec_pieces(smtp, stalwart, alias, pieces)
    assert reponse.pieces() == {}
    assert "taille supérieure à 14 Mo" in reponse.texte()
    assert "Bonjour, voici la facture." in reponse.texte()


def _gzip_au_controle_final_faux() -> bytes:
    archive = bytearray(gzip.compress(TEXTE_REVELATEUR))
    archive[-8] ^= 0xFF
    return bytes(archive)


def _jeton_base64url() -> bytes:
    charge = json.dumps({"iss": "https://login.exemple.org", "name": "Chloé Martin", "email": ADRESSE_REELLE}, ensure_ascii=False).encode()
    return b"Authorization: Bearer eyJhbGciOiJSUzI1NiJ9." + base64.urlsafe_b64encode(charge).rstrip(b"=") + b".c2lnbmF0dXJl\n"


BLOC = _bloc_blinde("PGP PUBLIC KEY BLOCK", IDENTITE_BINAIRE)
CORPS_ENCODE = base64.encodebytes(IDENTITE_BINAIRE)
PRESENTATIONS_REVELATRICES = {
    "indente": b"cle: |\n" + b"".join(b"    " + ligne for ligne in BLOC.splitlines(keepends=True)),
    "cite": b"".join(b"> " + ligne for ligne in BLOC.splitlines(keepends=True)),
    "fins de ligne html": BLOC.replace(b"\n", b"<br>\n"),
    "json echappe": json.dumps({"cle": BLOC.decode()}).encode(),
    "utf-16": BLOC.decode().encode("utf-16"),
    "crlf": BLOC.replace(b"\n", b"\r\n"),
    "vcard repliee": b"BEGIN:VCARD\r\nVERSION:3.0\r\nKEY;ENCODING=b:" + CORPS_ENCODE.replace(b"\n", b"\r\n ") + b"\r\nEND:VCARD\r\n",
    "derniere ligne courte": base64.encodebytes(b"x" * 13 + b"\nCordialement,\nAlice Martin\nalice@example.com\n"),
    "base64url": _jeton_base64url(),
    "colle a un chemin": b"https://lettre.exemple.org/desinscription/" + base64.b64encode(b"alice@example.com") + b"\n",
    "gzip au controle final faux": _gzip_au_controle_final_faux(),
    "faux bzip2 puis mime": b"BZh: 1\r\nContent-Type: text/plain\r\nContent-Transfer-Encoding: base64\r\n\r\nYWxpY2VAZXhhbXBsZS5jb20=\r\n",
    "base64 quatre fois": base64.b64encode(base64.b64encode(base64.b64encode(base64.b64encode(IDENTITE_BINAIRE)))),
    "zip puis message puis gzip": _archive_zip("transfert.eml", _message_avec_piece("cle.asc.gz", gzip.compress(BLOC))),
    "gzip demesure": gzip.compress(bytes(101 * 1024 * 1024)),
    "gzip tres morcele": gzip.compress(b"") * 200000,
}
PRESENTATIONS_SANS_ADRESSE = {
    "gzip a soixante-dix membres": b"".join(gzip.compress(os.urandom(48 * 1024)) for _ in range(70)),
    "message contenant une grosse archive": _message_avec_piece("export.zip", _archive_zip("export.csv", b"0;1;2;3;4;5;6;7\n" * (54 * 1024 * 1024 // 16))),
    "bloc cite sans adresse": b"".join(b"> " + ligne for ligne in _bloc_blinde("PGP PUBLIC KEY BLOCK", bytes(range(256)) * 2).splitlines(keepends=True)),
    "empreintes": b"\n".join(hashlib.sha256(str(numero).encode()).hexdigest().encode() for numero in range(2000)),
}


@pytest.mark.parametrize("presentation", sorted(PRESENTATIONS_REVELATRICES))
def test_piece_revelant_l_adresse_reconnue_sous_cette_presentation(presentation):
    contenu = PRESENTATIONS_REVELATRICES[presentation]
    assert ADRESSE_REELLE.encode() not in contenu
    assert _nettoyeur().reveals(contenu) is True


@pytest.mark.parametrize("presentation", sorted(PRESENTATIONS_SANS_ADRESSE))
def test_piece_sans_adresse_conservee_sous_cette_presentation(presentation):
    assert _nettoyeur().reveals(PRESENTATIONS_SANS_ADRESSE[presentation]) is False


@pytest.mark.parametrize("nom", sorted(PIECES_SANS_ADRESSE))
def test_reponse_piece_encodee_ou_compressee_sans_adresse_conservee(client_stalwart, stalwart, alias, smtp, nom):
    type_mime, contenu = PIECES_SANS_ADRESSE[nom]
    reponse = _reponse_avec_piece(smtp, stalwart, alias, nom, contenu, type_mime)
    assert reponse.pieces() == {nom: contenu}
    assert stalwart.envoyes_a(ADRESSE_REELLE) == []


def _rebond(smtp, faux, alias, **options):
    transferer(smtp, alias)
    [remise] = faux.remises
    faux.vider()
    dsn = avis_de_non_remise(remise.expediteur, ADRESSE_REELLE, remise.message["From"], **options)
    return livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES))


def _sans_message_id(brut: bytes) -> bytes:
    return b"\r\n".join(ligne for ligne in brut.split(b"\r\n") if not ligne.lower().startswith(b"message-id:"))


def test_avis_de_non_remise_sans_message_id_traite(client_stalwart, stalwart, alias, db, smtp):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    stalwart.vider()
    dsn = _sans_message_id(avis_de_non_remise(remise.expediteur, ADRESSE_REELLE, remise.message["From"]))
    requete = livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)
    assert livrer(smtp, requete).code == ACCEPTE
    assert sante(db).state == "suspended"
    assert livrer(smtp, requete).code == ACCEPTE


def test_message_sans_message_id_non_retransmis_apres_report(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.core import config

    second = creer_alias(client_stalwart, stalwart, destination="bob@example.com", cle=alias["cle"])
    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 2)
    for _ in range(2):
        assert livrer(smtp, livraison(second["alias_email"], message_brut(second["alias_email"]))).code == ACCEPTE
    stalwart.vider()
    requete = livraison([alias["alias_email"], second["alias_email"]], _sans_message_id(message_brut(alias["alias_email"])))
    codes = [livrer(smtp, requete).code for _ in range(3)]
    assert codes == [451, 451, 451]
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) == 1


def test_messages_distincts_sans_message_id_tous_transmis(client_stalwart, stalwart, alias, smtp):
    for sujet in ("Premier", "Second"):
        brut = _sans_message_id(message_brut(alias["alias_email"], sujet=sujet))
        assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    assert len(stalwart.envoyes_a(ADRESSE_REELLE)) == 2


def test_avis_de_non_remise(client_stalwart, stalwart, alias, db, smtp):
    reponse = _rebond(smtp, stalwart, alias)
    assert reponse.code == ACCEPTE
    assert statut_alias(db, alias) == "pending"
    assert sante(db).state == "suspended" and sante(db).reason == "hard_bounce"
    assert stalwart.remises == []
    assert transferer(smtp, alias).code == ACCEPTE
    assert stalwart.remises == []


def test_avis_de_non_remise_au_format_de_stalwart(client_stalwart, stalwart, alias, db, smtp):
    _rebond(smtp, stalwart, alias, statut="5.1.0", mta_rapporteur=AUTHSERV_ID, message_complet=True)
    assert statut_alias(db, alias) == "pending"
    assert sante(db).reason == "hard_bounce"


def test_avis_de_non_remise_temporaire_degrade(client_stalwart, stalwart, alias, db, smtp):
    _rebond(smtp, stalwart, alias, statut="4.2.2")
    assert statut_alias(db, alias) == "active"
    assert sante(db).state == "degraded"


def test_avis_de_retard_ignore(client_stalwart, stalwart, alias, db, smtp):
    _rebond(smtp, stalwart, alias, statut="4.4.7", action="delayed")
    assert sante(db) is None


def test_refus_du_relais_par_notre_serveur_ne_suspend_pas(client_stalwart, stalwart, alias, db, smtp):
    _rebond(smtp, stalwart, alias, statut="5.7.1", mta_rapporteur=AUTHSERV_ID)
    assert statut_alias(db, alias) == "active"
    assert sante(db) is None


def test_avis_de_non_remise_falsifie_ignore(client_stalwart, stalwart, alias, db, smtp):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    local, _, domaine = remise.expediteur.partition("@")
    falsifie = f"{local[:-4]}0000@{domaine}" if not local.endswith("0000") else f"{local[:-4]}1111@{domaine}"
    for enveloppe in (falsifie, ADRESSE_DE_REBOND):
        dsn = avis_de_non_remise(enveloppe, ADRESSE_REELLE, remise.message["From"])
        assert livrer(smtp, livraison(enveloppe, dsn, enveloppe="")).code == ACCEPTE
    autre = avis_de_non_remise(remise.expediteur, "bob@example.com", remise.message["From"])
    assert livrer(smtp, livraison(remise.expediteur, autre, enveloppe="")).code == ACCEPTE
    assert statut_alias(db, alias) == "active"
    assert sante(db) is None


JOUR = 24 * 3600


def _horloge(monkeypatch, instant):
    from app.services import stalwart_service

    monkeypatch.setattr(stalwart_service, "_now", lambda: instant)


def _rebond_vers(smtp, enveloppe, origine):
    dsn = avis_de_non_remise(enveloppe, ADRESSE_REELLE, origine)
    return livrer(smtp, livraison(enveloppe, dsn, enveloppe="", resultats=RESULTATS_NEUTRES))


@pytest.mark.parametrize("delai, attendu", [(0, "suspended"), (29 * JOUR, "suspended"), (31 * JOUR, None)])
def test_jeton_de_rebond_expire_apres_trente_jours(client_stalwart, stalwart, alias, db, smtp, monkeypatch, delai, attendu):
    depart = time.time()
    _horloge(monkeypatch, depart)
    transferer(smtp, alias)
    [remise] = stalwart.remises
    stalwart.vider()
    _horloge(monkeypatch, depart + delai)
    assert _rebond_vers(smtp, remise.expediteur, remise.message["From"]).code == ACCEPTE
    assert (sante(db).state if sante(db) else None) == attendu


def test_date_du_jeton_de_rebond_signee(client_stalwart, stalwart, alias, db, smtp, monkeypatch):
    depart = time.time()
    _horloge(monkeypatch, depart - 40 * JOUR)
    transferer(smtp, alias)
    [remise] = stalwart.remises
    _horloge(monkeypatch, depart)
    local, _, domaine = remise.expediteur.partition("@")
    base, _, jeton = local.partition("+")
    rajeuni = f"{base}+{int(depart // JOUR):04x}{jeton[4:]}@{domaine}"
    assert rajeuni != remise.expediteur
    assert _rebond_vers(smtp, rajeuni, remise.message["From"]).code == ACCEPTE
    assert sante(db) is None


def _ancien_jeton(origine, destinataire):
    import hmac as module_hmac

    from app.core import config

    matiere = f"verp:{parseaddr(origine)[1].lower()}\0{destinataire.lower()}"
    return module_hmac.new(config.HMAC_SECRET.encode(), matiere.encode(), hashlib.sha256).hexdigest()[:24]


@pytest.mark.parametrize("avant_la_fin, attendu", [(True, "suspended"), (False, None)])
def test_ancien_jeton_de_rebond_accepte_pendant_la_transition(client_stalwart, stalwart, alias, db, smtp, monkeypatch, avant_la_fin, attendu):
    from datetime import datetime, timezone

    from app.core import config

    fin = config.VERP_LEGACY_ACCEPTED_UNTIL.replace(tzinfo=timezone.utc).timestamp()
    transferer(smtp, alias)
    [remise] = stalwart.remises
    _horloge(monkeypatch, fin - JOUR if avant_la_fin else fin + 1)
    domaine = remise.expediteur.partition("@")[2]
    ancienne = f"bounces+{_ancien_jeton(remise.message['From'], ADRESSE_REELLE)}@{domaine}"
    assert _rebond_vers(smtp, ancienne, remise.message["From"]).code == ACCEPTE
    assert (sante(db).state if sante(db) else None) == attendu
    assert datetime(2027, 1, 15) < config.VERP_LEGACY_ACCEPTED_UNTIL <= datetime(2027, 3, 1)


def test_avis_de_non_remise_sans_entetes_ignore(client_stalwart, stalwart, alias, db, smtp):
    _rebond(smtp, stalwart, alias, avec_entetes=False)
    assert statut_alias(db, alias) == "active"


def test_avis_de_non_remise_d_une_reponse_previent_le_titulaire(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture")
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats))
    [reponse] = stalwart.remises
    stalwart.vider()
    dsn = avis_de_non_remise(reponse.expediteur, "jean.dupont@exemple.org", reponse.message["From"])
    livrer(smtp, livraison(reponse.expediteur, dsn, enveloppe=""))
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert "n'a pas pu être remise" in avis.texte()


def test_enveloppe_de_rebond_propre_a_chaque_envoi(client_stalwart, stalwart, alias, smtp):
    from app.services import stalwart_service

    transferer(smtp, alias)
    premiere = stalwart.remises[-1].expediteur
    origine = stalwart.remises[-1].message["Reply-To"]
    second = creer_alias(client_stalwart, stalwart, destination="bob@example.com", cle=alias["cle"])
    transferer(smtp, second)
    assert stalwart.remises[-1].expediteur != premiere
    assert len(premiere.partition("@")[0]) <= 64
    assert stalwart_service.bounce_sender(origine, ADRESSE_REELLE) == premiere


def test_courriels_du_service_envoyes_par_stalwart(client_stalwart, stalwart):
    from app.services import email_service

    email_service.send_beta_reactivated("carole@example.com")
    [remise] = stalwart.remises
    assert remise.destinataires == ["carole@example.com"]
    assert parseaddr(remise.message["From"]) == ("Veilix", f"noreply@{DOMAINE_ALIAS}")
    assert remise.expediteur.endswith(f"@{DOMAINE_ALIAS}") and remise.expediteur.startswith("bounces+")
    assert remise.message["Subject"] == "Votre accès à la bêta Veilix est réactivé"
    assert "de nouveau actif" in remise.texte()


DOMAINE_SYSTEME = "notifications.veilix.fr"


@pytest.fixture
def domaine_systeme(stalwart, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "SYSTEM_DOMAIN", DOMAINE_SYSTEME)
    monkeypatch.setattr(config, "INTERNAL_DOMAINS", config.INTERNAL_DOMAINS | {DOMAINE_SYSTEME})


def test_courriels_du_service_envoyes_depuis_leur_propre_domaine(client_stalwart, stalwart, domaine_systeme):
    from app.services import email_service

    email_service.send_beta_reactivated("carole@example.com")
    [remise] = stalwart.remises
    assert parseaddr(remise.message["From"]) == ("Veilix", f"noreply@{DOMAINE_SYSTEME}")
    assert remise.expediteur.startswith("bounces+") and remise.expediteur.endswith(f"@{DOMAINE_SYSTEME}")
    assert remise.message["Message-ID"].endswith(f"@{DOMAINE_SYSTEME}>")


def test_transferts_restent_sur_le_domaine_des_alias(client_stalwart, stalwart, alias, smtp, domaine_systeme):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    assert remise.message["From"].endswith(f"@{DOMAINE_ALIAS}>")
    assert remise.expediteur.endswith(f"@{DOMAINE_ALIAS}")
    assert remise.message["Message-ID"].endswith(f"@{DOMAINE_ALIAS}>")


def test_rebond_d_un_courriel_du_service_suspend_la_destination(client_stalwart, stalwart, alias, db, smtp, domaine_systeme):
    from app.services import email_service

    email_service.send_beta_reactivated(ADRESSE_REELLE)
    [remise] = stalwart.remises
    stalwart.vider()
    assert _rebond_vers(smtp, remise.expediteur, remise.message["From"]).code == ACCEPTE
    assert sante(db).state == "suspended" and sante(db).reason == "hard_bounce"


@pytest.mark.parametrize("expediteur, attendu", [
    (f"Veilix <noreply@{DOMAINE_SYSTEME}>", DOMAINE_SYSTEME),
    (f"noreply@{DOMAINE_SYSTEME.upper()}", DOMAINE_SYSTEME),
    (f"Jean <abc123@{DOMAINE_ALIAS}>", DOMAINE_ALIAS),
    ("contact@client.example", DOMAINE_ALIAS),
    ("", DOMAINE_ALIAS),
])
def test_message_id_sur_le_domaine_d_envoi(domaine_systeme, expediteur, attendu):
    from app.services import mime_service

    assert mime_service.message_id_domain(expediteur) == attendu
    brut = mime_service.build_mime({"from": expediteur or f"x@{DOMAINE_ALIAS}", "to": "alice@example.com", "subject": "s", "text": "t"})
    if expediteur:
        assert f"@{attendu}>".encode() in brut.split(b"Message-ID:", 1)[1].split(b"\r\n", 1)[0]


def test_adresses_acceptees_sur_le_domaine_systeme(db, domaine_systeme):
    from app.services import recipient_service, stalwart_service

    rebond = stalwart_service.bounce_sender(f"noreply@{DOMAINE_SYSTEME}", ADRESSE_REELLE)
    jeton = rebond.partition("+")[2].partition("@")[0]
    assert rebond.endswith(f"@{DOMAINE_SYSTEME}")
    assert recipient_service.decide(db, rebond).accept
    assert not recipient_service.decide(db, f"noreply@{DOMAINE_SYSTEME}").accept
    assert recipient_service.decide(db, f"direct+{jeton}@{DOMAINE_SYSTEME}").accept
    assert stalwart_service.bounce_token(f"bounces+{jeton}@autre.example") is None


def test_courriel_chiffre_envoye_tel_quel(client_stalwart, stalwart):
    from app.services import email_service

    mime = b"From: alias@alias.veilix-tests.fr\r\nTo: alice@example.com\r\nSubject: ...\r\nMIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\nchiffre\r\n"
    email_service.send_mime(ADRESSE_REELLE, mime)
    [remise] = stalwart.remises
    assert remise.brut == mime
    assert remise.destinataires == [ADRESSE_REELLE]
    assert remise.expediteur.startswith("bounces+")


def test_anciennes_routes_de_reception_absentes(client_stalwart, stalwart, alias, db):
    evenement = {"event": "failed", "severity": "permanent", "recipient": ADRESSE_REELLE, "message": {"headers": {"from": f"x via Veilix <{alias['alias_email']}>", "to": ADRESSE_REELLE, "subject": "x"}}}
    assert client_stalwart.post("/email/events", json={"event-data": evenement}).status_code == 404
    assert client_stalwart.post("/email/inbound", data={"recipient": alias["alias_email"], "from": CORRESPONDANT, "body-plain": "Bonjour"}).status_code == 404
    assert client_stalwart.get("/email/events").status_code == 404
    assert client_stalwart.get("/email/inbound").status_code == 404
    assert stalwart.remises == []
    assert sante(db) is None


def _appel_brut(chemin):
    from app.main import app

    lectures = []
    statuts = []

    async def recevoir():
        lectures.append(chemin)
        return {"type": "http.request", "body": b"a=1", "more_body": False}

    async def envoyer(message):
        if message["type"] == "http.response.start":
            statuts.append(message["status"])

    entetes_http = [(b"host", b"testserver"), (b"content-type", b"application/x-www-form-urlencoded"), (b"content-length", b"3")]
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": chemin, "raw_path": chemin.encode(), "query_string": b"", "root_path": "", "headers": entetes_http, "client": ("127.0.0.1", 1), "server": ("testserver", 80)}
    asyncio.run(app(scope, recevoir, envoyer))
    return statuts, lectures


@pytest.mark.parametrize("chemin", ["/email/inbound", "/email/events"])
def test_anciennes_routes_refusees_sans_lire_le_corps(stalwart, chemin):
    assert _appel_brut(chemin) == ([404], [])


def test_gabarit_de_production_sans_fournisseur_historique():
    lignes = (BACKEND.parent / "deploy" / "app" / "env.example").read_text(encoding="utf-8").splitlines()
    assert not [ligne for ligne in lignes if ligne.startswith(("MAILGUN_", "EMAIL_PROVIDER"))]


def test_environnement_local_sans_fournisseur_historique():
    compose = (BACKEND.parent / "docker-compose.yml").read_text(encoding="utf-8")
    assert "EMAIL_PROVIDER" not in compose
    assert "MAILGUN" not in compose


def test_aucune_adresse_ni_ip_dans_les_journaux(client_stalwart, stalwart, alias, caplog, smtp):
    import logging

    caplog.set_level(logging.DEBUG)
    _rebond(smtp, stalwart, alias)
    journal = caplog.text
    for fragment in ("jean.dupont", "alice@", "192.0.2.10", "127.0.0.1", alias["alias_email"].split("@")[0], "bounces+"):
        assert fragment not in journal


ENV_STALWART_PRODUCTION = {
    "APP_ENV": "production",
    "CLIENT_IP_HEADER": "X-Real-IP",
    "FRONTEND_URL": "https://veilix.fr",
    "CORS_ORIGINS": "https://veilix.fr",
    "KEK_PROVIDER": "scaleway",
    "KEK_SCALEWAY_KEY_ID": "cle-de-test",
    "KEK_SCALEWAY_SECRET_KEY": "secret-de-test",
    "DOMAIN": "alias.veilix.fr",
    "REPLY_DOMAIN": "alias.veilix.fr",
    "STALWART_SMTP_HOST": "stalwart",
    "STALWART_SMTP_PORT": "587",
    "STALWART_SMTP_USER": "bounces@alias.veilix.fr",
    "STALWART_SMTP_PASSWORD": "p" * 48,
    "STALWART_INBOUND_SECRET": "h" * 48,
    "STALWART_INBOUND_HOST": "veilix-prod-api",
    "STALWART_AUTHSERV_ID": "mx.veilix.fr",
    "BOUNCE_ADDRESS": "bounces@alias.veilix.fr",
}


def demarrer(**reglages):
    env = dict(os.environ, **ENV_STALWART_PRODUCTION)
    env.update(reglages)
    script = "from app.core import config; print(config.SENDING_DOMAIN, sorted(config.INTERNAL_DOMAINS))"
    return subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)


def test_configuration_production_complete_demarre():
    resultat = demarrer()
    assert resultat.returncode == 0, resultat.stderr
    assert resultat.stdout.split()[0] == "alias.veilix.fr"


@pytest.mark.parametrize("reglages, message", [
    ({"STALWART_INBOUND_SECRET": ""}, "STALWART_INBOUND_SECRET"),
    ({"STALWART_INBOUND_SECRET": "court"}, "STALWART_INBOUND_SECRET"),
    ({"STALWART_INBOUND_HOST": ""}, "STALWART_INBOUND_HOST"),
    ({"STALWART_SMTP_PASSWORD": ""}, "STALWART_SMTP"),
    ({"STALWART_SMTP_PASSWORD": "p" * 31}, "STALWART_SMTP_PASSWORD"),
    ({"STALWART_SMTP_HOST": ""}, "STALWART_SMTP"),
    ({"STRIPE_WEBHOOK_SECRET": "whsec_" + "w" * 25}, "STRIPE_WEBHOOK_SECRET"),
    ({"STATS_API_TOKEN": "s" * 31}, "STATS_API_TOKEN"),
    ({"STALWART_AUTHSERV_ID": ""}, "STALWART_AUTHSERV_ID"),
    ({"BOUNCE_ADDRESS": ""}, "BOUNCE_ADDRESS"),
    ({"BOUNCE_ADDRESS": "bounces@autre.example"}, "BOUNCE_ADDRESS"),
    ({"BOUNCE_ADDRESS": "bounces+x@alias.veilix.fr"}, "BOUNCE_ADDRESS"),
    ({"REPLY_DOMAIN": "mg.veilix.fr"}, "REPLY_DOMAIN"),
    ({"STALWART_INBOUND_MEMORY_MB": "8"}, "STALWART_INBOUND_MEMORY_MB"),
])
def test_configuration_production(reglages, message):
    resultat = demarrer(**reglages)
    assert resultat.returncode != 0
    assert message in resultat.stderr


def test_domaine_des_courriels_du_service_reconnu_comme_interne():
    resultat = demarrer(SYSTEM_DOMAIN="notifications.veilix.fr")
    assert resultat.returncode == 0, resultat.stderr
    assert "'notifications.veilix.fr'" in resultat.stdout


def test_domaine_des_courriels_du_service_invalide_refuse():
    resultat = demarrer(SYSTEM_DOMAIN="pas un domaine")
    assert resultat.returncode != 0
    assert "SYSTEM_DOMAIN" in resultat.stderr


def test_secrets_partages_assez_longs_acceptes_en_production():
    resultat = demarrer(STALWART_SMTP_PASSWORD="p" * 32, STRIPE_WEBHOOK_SECRET="whsec_" + "w" * 32, STATS_API_TOKEN="s" * 32)
    assert resultat.returncode == 0, resultat.stderr


def test_secrets_partages_courts_toleres_hors_production():
    resultat = demarrer(APP_ENV="development", KEK_PROVIDER="local", STALWART_SMTP_PASSWORD="court", STRIPE_WEBHOOK_SECRET="whsec_court", STATS_API_TOKEN="court")
    assert resultat.returncode == 0, resultat.stderr


@pytest.mark.parametrize("valeur, attendu", [(None, 480), ("120", 120)])
def test_budget_memoire_reglable(valeur, attendu):
    env = dict(os.environ, **ENV_STALWART_PRODUCTION)
    env.pop("STALWART_INBOUND_MEMORY_MB", None)
    if valeur is not None:
        env["STALWART_INBOUND_MEMORY_MB"] = valeur
    script = "from app.services import smtp_inbound; print(smtp_inbound.MEMORY_BUDGET_BYTES)"
    resultat = subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)
    assert resultat.returncode == 0, resultat.stderr
    assert int(resultat.stdout) == attendu * 1024 * 1024


def _port_libre() -> int:
    import socket

    with socket.socket() as prise:
        prise.bind(("127.0.0.1", 0))
        return prise.getsockname()[1]


@pytest.mark.parametrize("hote, ecoute", [("127.0.0.1", True), ("", False)])
def test_reception_demarree_avec_l_api(stalwart, monkeypatch, hote, ecoute):
    from fastapi.testclient import TestClient

    from app.core import config
    from app.main import app

    port = _port_libre()
    monkeypatch.setattr(config, "STALWART_INBOUND_HOST", hote)
    monkeypatch.setattr(config, "STALWART_INBOUND_PORT", port)
    with TestClient(app):
        if ecoute:
            with SMTP_REEL("127.0.0.1", port, timeout=10) as client:
                assert client.ehlo("stalwart")[0] == 250
        else:
            with pytest.raises(OSError):
                SMTP_REEL("127.0.0.1", port, timeout=2)
    with pytest.raises(OSError):
        SMTP_REEL("127.0.0.1", port, timeout=2)


def test_domaines_personnalises_acceptes_avec_stalwart():
    resultat = demarrer(CUSTOM_DOMAINS_ENABLED="true")
    assert resultat.returncode == 0, resultat.stderr


def test_zone_de_test_des_domaines_refusee_en_production():
    resultat = demarrer(CUSTOM_DOMAINS_TEST_ZONE="staging.veilix.fr")
    assert resultat.returncode != 0
    assert "CUSTOM_DOMAINS_TEST_ZONE" in resultat.stderr


def test_anciennes_variables_mailgun_ignorees():
    resultat = demarrer(EMAIL_PROVIDER="mailgun", MAILGUN_API_KEY="cle", MAILGUN_DOMAIN="mg.veilix.fr", MAILGUN_SIGNING_KEY="signature")
    assert resultat.returncode == 0, resultat.stderr
    assert resultat.stdout.split()[0] == "alias.veilix.fr"
    assert "mg.veilix.fr" not in resultat.stdout


INJECTION_GUILLEMETS = (
    "spf=none smtp.helo=mail.attaquant.example; "
    'spf=none smtp.mailfrom="x; dmarc=pass header.from=exemple.org @attaquant.example"; '
    "dmarc=none header.from=exemple.org policy.dmarc=none"
)


def test_dmarc_pass_entre_guillemets_ignore(client_stalwart, stalwart, alias, smtp):
    brut = message_brut(alias["alias_email"])
    livrer(smtp, livraison(alias["alias_email"], brut, enveloppe='"x; dmarc=pass header.from=exemple.org "@attaquant.example', resultats=INJECTION_GUILLEMETS))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


@pytest.mark.parametrize("valeur, attendu", [
    (f"{AUTHSERV_ID}; {INJECTION_GUILLEMETS}", [("spf", "none"), ("spf", "none"), ("dmarc", "none")]),
    (f'{AUTHSERV_ID}; spf=none smtp.mailfrom="x\\"; dmarc=pass "@a.example; dmarc=fail header.from=a.example', [("spf", "none"), ("dmarc", "fail")]),
    (f"{AUTHSERV_ID}; spf=none (commentaire ; dmarc=pass (imbriqué ; \"x\") fin) smtp.mailfrom=a@a.example; dmarc=fail header.from=a.example", [("spf", "none"), ("dmarc", "fail")]),
    (f"{AUTHSERV_ID} 1; dkim = pass header.d=a.example; dmarc=pass reason=\"aligné ; ok\" header.from=a.example", [("dkim", "pass"), ("dmarc", "pass")]),
    (f"{AUTHSERV_ID}; none", []),
])
def test_lecture_des_resultats_conforme_rfc_8601(valeur, attendu):
    from app.services import stalwart_service

    authserv, resultats = stalwart_service.parse_results(valeur)
    assert authserv == AUTHSERV_ID
    assert [(methode, resultat) for methode, resultat, _ in resultats] == attendu


def test_proprietes_lues_hors_guillemets(smtp):
    from app.services import stalwart_service

    _, resultats = stalwart_service.parse_results(f'{AUTHSERV_ID}; spf=pass smtp.mailfrom="a; b"@a.example; dmarc=pass header.from=A.Example.')
    assert resultats[0][2] == {"smtp.mailfrom": '"a; b"@a.example'}
    assert resultats[1][2] == {"header.from": "a.example."}


@pytest.mark.parametrize("valeur", [
    f'{AUTHSERV_ID}; spf=none smtp.mailfrom="x; dmarc=pass header.from=a.example',
    f"{AUTHSERV_ID}; spf=none (commentaire non fermé smtp.mailfrom=a@a.example; dmarc=pass header.from=a.example",
    f"{AUTHSERV_ID}; spf=none smtp.mailfrom=a@a.example) dmarc=pass header.from=a.example",
    f"{AUTHSERV_ID}; spf=none smtp.mailfrom=a@a.example dmarc; dmarc=pass header.from=a.example",
    f"{AUTHSERV_ID}; spf=none smtp.mailfrom=a@a.example; ; dmarc=pass header.from=a.example",
    f"{AUTHSERV_ID}; spf=none smtp.mailfrom==a@a.example; dmarc=pass header.from=a.example",
])
def test_resultats_mal_formes_refuses(valeur):
    from app.services import stalwart_service

    with pytest.raises(ValueError):
        stalwart_service.parse_results(valeur)


@pytest.mark.parametrize("resultats", [
    "spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org; dmarc=fail header.from=exemple.org",
    "spf=pass smtp.mailfrom=jean.dupont@exemple.org; spf=fail smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org",
    'dkim=pass header.d=exemple.org; spf=pass smtp.mailfrom="jean.dupont@exemple.org; dmarc=pass header.from=exemple.org',
    "dkim=pass header.d=exemple.org; spf=pass smtp.mailfrom=jean.dupont@exemple.org (; dmarc=pass header.from=exemple.org",
])
def test_resultats_ambigus_aucun_verdict_retenu(client_stalwart, stalwart, alias, resultats, smtp):
    from app.services import stalwart_service

    verdicts = stalwart_service.trusted_verdicts([("Authentication-Results", f" {AUTHSERV_ID};\r\n\t{resultats}\r\n")])
    assert verdicts.dmarc != "pass" and verdicts.spf != "pass" and verdicts.dkim != "pass"
    livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]), resultats=resultats))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


def test_resultats_ambigus_gardent_le_score_de_spam(client_stalwart, stalwart, alias, smtp):
    resultats = "spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org; dmarc=pass header.from=exemple.org"
    livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]), resultats=resultats, score_spam="spam, score=12.00"))
    assert stalwart.remises == []


RESULTATS_DMARC_SEUL = "dkim=none; spf=none smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from={domaine}"
RESULTATS_USURPATION = "dkim=pass header.d=attaquant.example header.s=s1; spf=fail smtp.mailfrom=pdg@banque.example; dmarc=pass header.from=attaquant.example"


def _brut_avec_from(destinataire, champs_from, sujet="Virement urgent"):
    lignes = [f"From: {valeur}" for valeur in champs_from]
    lignes += [f"To: {destinataire}", f"Subject: {sujet}", f"Message-ID: <{secrets.token_hex(8)}@attaquant.example>", "Date: Fri, 11 Dec 2026 10:00:00 +0000", "", "Payez.", ""]
    return "\r\n".join(lignes).encode()


@pytest.mark.parametrize("champs_from", [
    ["a@attaquant.example, b@attaquant.example"],
    ["pdg@banque.example <a@attaquant.example>"],
    ["a@attaquant.example", "pdg@banque.example"],
    ["Groupe: a@attaquant.example, b@attaquant.example;"],
    ["pas une adresse"],
])
def test_from_illisible_ou_multiple_non_verifie_sans_repli_sur_l_enveloppe(client_stalwart, stalwart, alias, champs_from, smtp):
    brut = _brut_avec_from(alias["alias_email"], champs_from)
    reponse = livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="pdg@banque.example", resultats=RESULTATS_USURPATION))
    assert reponse.code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None
    nom, adresse = parseaddr(remise.message["From"])
    assert adresse == alias["alias_email"]
    assert "banque" not in nom


def test_dmarc_pass_d_un_autre_domaine_non_retenu(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias, resultats=RESULTATS_DMARC_SEUL.format(domaine="attaquant.example"))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


@pytest.mark.parametrize("expediteur, domaine", [
    ("Jean Dupont <jean.dupont@exemple.org>", "exemple.org"),
    ("Jean Dupont <jean.dupont@Exemple.ORG>", "EXEMPLE.org."),
    ("Jean <jean@café.example>", "xn--caf-dma.example"),
    ("Jean <jean@xn--caf-dma.example>", "café.example"),
    ("Jean <jean@faß.example>", "xn--fa-hia.example"),
])
def test_dmarc_pass_du_domaine_affiche_retenu(client_stalwart, stalwart, alias, expediteur, domaine, smtp):
    brut = _brut_avec_from(alias["alias_email"], [expediteur], sujet="Facture de novembre")
    livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_DMARC_SEUL.format(domaine=domaine)))
    [remise] = stalwart.remises
    assert remise.message["Subject"] == "Facture de novembre"
    assert remise.message["Reply-To"].startswith("reply+")


@pytest.mark.parametrize("domaine, attendu", [
    ("faß.example", "xn--fa-hia.example"),
    ("Straße.de.", "xn--strae-oqa.de"),
    ("café.example", "xn--caf-dma.example"),
    ("Exemple.ORG", "exemple.org"),
    ("ab--cd.example", "ab--cd.example"),
    ("a_b.example", "a_b.example"),
    ("xn--fa-hia.example", "xn--fa-hia.example"),
])
def test_domaine_compare_selon_idna_2008(domaine, attendu):
    from app.services import sender_auth

    assert sender_auth.comparable_domain(domaine) == attendu


def test_domaine_ss_distinct_du_eszett():
    from app.services import sender_auth

    assert sender_auth.dmarc_aligned("jean@faß.example", "xn--fa-hia.example")
    assert not sender_auth.dmarc_aligned("jean@faß.example", "fass.example")
    assert not sender_auth.dmarc_aligned("jean@fass.example", "faß.example")


def test_reponse_refusee_si_from_illisible_meme_avec_enveloppe_du_titulaire(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    for champs in (["a@attaquant.example, alice@example.com"], ["alice@example.com <a@attaquant.example>"]):
        brut = _brut_avec_from(adresse_de_reponse, champs, sujet="Re: Facture")
        resultats = "dkim=pass header.d=attaquant.example; spf=pass smtp.mailfrom=alice@example.com; dmarc=pass header.from=attaquant.example"
        assert livrer(smtp, livraison(adresse_de_reponse, brut, enveloppe=ADRESSE_REELLE, resultats=resultats)).code == ACCEPTE
    assert stalwart.remises == []


def test_reservation_agrandie_pendant_la_lecture(monkeypatch):
    from app.services import smtp_inbound

    monkeypatch.setattr(smtp_inbound, "MEMORY_BUDGET_BYTES", 1_000_000 * smtp_inbound.COST_PER_BYTE)
    monkeypatch.setattr(smtp_inbound, "RESERVATION_STEP_BYTES", 10_000)

    async def lire(occupe: int, contenu: bytes):
        budget = smtp_inbound._Budget()
        budget.reserve(occupe)
        recepteur = smtp_inbound._Receiver(smtp_inbound._Handler(budget), asyncio.get_running_loop())
        recepteur._reader = asyncio.StreamReader()
        recepteur._reader.feed_data(contenu + b".\r\n")
        recepteur._reader.feed_eof()
        _, refus = await recepteur._read_data()
        return refus, budget.used, recepteur.reserved

    corps = (b"y" * 998 + b"\r\n") * 300
    refus, utilise, reserve = asyncio.run(lire(800_000 * smtp_inbound.COST_PER_BYTE, corps))
    assert refus == smtp_inbound.OVER_BUDGET
    assert utilise <= smtp_inbound.MEMORY_BUDGET_BYTES
    refus, utilise, reserve = asyncio.run(lire(0, corps))
    assert refus is None
    assert reserve >= smtp_inbound._cost(len(corps), 300)
    assert utilise == reserve


RESULTATS_DESYNCHRONISES = "dkim=fail header.d=banque.example; dkim=pass header.d=attaquant.example header.s=s1; spf=fail smtp.mailfrom=x@attaquant.example; dmarc=fail header.from=banque.example"


def test_signature_dkim_lue_dans_le_verdict_et_non_dans_les_en_tetes_bruts(client_stalwart, stalwart, alias, smtp):
    brut = (
        "From: pdg@banque.example\r\n"
        f"To: {alias['alias_email']}\r\n"
        "Subject: Virement urgent\r\n"
        "DKIM-Signature: v=1; a=rsa-sha256; d=banque.example; s=s1; b=AAAA\r\n"
        "ligne sans deux-points\r\n"
        "DKIM-Signature: v=1; a=rsa-sha256; d=attaquant.example; s=s1; b=BBBB\r\n"
        "\r\n"
        "Payez.\r\n"
    ).encode()
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="x@attaquant.example", resultats=RESULTATS_DESYNCHRONISES)).code == ACCEPTE
    for remise in stalwart.remises:
        assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
        assert remise.message["Reply-To"] is None


def test_dmarc_en_echec_jamais_authentifie(client_stalwart, stalwart, alias, smtp):
    resultats = "dkim=pass header.d=exemple.org header.s=s1; spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=fail header.from=exemple.org"
    transferer(smtp, alias, resultats=resultats)
    for remise in stalwart.remises:
        assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")


def test_blocage_de_domaine_couvre_l_enveloppe(client_stalwart, stalwart, alias, smtp):
    assert client_stalwart.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(alias["cle"]), json={"sender": "@spam.example"}).status_code == 200
    brut = message_brut(alias["alias_email"], expediteur="Promo <promo@autre.example>")
    resultats = "dkim=none; spf=pass smtp.mailfrom=rebonds@spam.example; dmarc=none header.from=autre.example"
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="rebonds@spam.example", resultats=resultats)).code == ACCEPTE
    assert stalwart.remises == []


def test_blocage_d_adresse_couvre_la_sous_adresse(client_stalwart, stalwart, alias, smtp):
    assert client_stalwart.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(alias["cle"]), json={"sender": "jean.dupont@exemple.org"}).status_code == 200
    brut = message_brut(alias["alias_email"], expediteur="Jean <jean.dupont+promo@exemple.org>")
    resultats = "dkim=pass header.d=exemple.org; spf=pass smtp.mailfrom=jean.dupont+promo@exemple.org; dmarc=pass header.from=exemple.org"
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=resultats)).code == ACCEPTE
    assert stalwart.remises == []


@pytest.mark.parametrize("champs_from", [
    ["spammer@evil.example, autre@evil.example"],
    ["spammer@evil.example", "autre@evil.example"],
    ["spammer@evil.example (Spam, Inc)"],
])
def test_expediteur_bloque_meme_avec_un_from_illisible(client_stalwart, stalwart, alias, smtp, champs_from):
    assert client_stalwart.post(f"/alias/{alias['id']}/blocked-senders", headers=entetes(alias["cle"]), json={"sender": "spammer@evil.example"}).status_code == 200
    brut = _brut_avec_from(alias["alias_email"], champs_from)
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="spammer@evil.example", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert stalwart.remises == []


def _imbrique(destinataire: str, profondeur: int) -> bytes:
    lignes = [f"From: {CORRESPONDANT}", f"To: {destinataire}", "Subject: Poupees russes", "MIME-Version: 1.0"]
    for niveau in range(profondeur):
        lignes += [f'Content-Type: multipart/mixed; boundary="b{niveau}"', "", f"--b{niveau}"]
    lignes += ["Content-Type: text/plain", "", "fond"]
    for niveau in reversed(range(profondeur)):
        lignes += [f"--b{niveau}--"]
    return "\r\n".join(lignes + [""]).encode()


def _milliers_de_parties(destinataire: str, nombre: int) -> bytes:
    lignes = [f"From: {CORRESPONDANT}", f"To: {destinataire}", "Subject: Confettis", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="c"', ""]
    for _ in range(nombre):
        lignes += ["--c", "", "x"]
    return "\r\n".join(lignes + ["--c--", ""]).encode()


@pytest.fixture
def avis_non_remis(monkeypatch):
    from app.services import email_service

    prevenus = []
    monkeypatch.setattr(email_service, "send_forward_undelivered", lambda *avis: prevenus.append(avis))
    return prevenus


def test_message_trop_imbrique_accepte_puis_abandonne(client_stalwart, stalwart, alias, smtp, avis_non_remis):
    reponse = livrer(smtp, livraison(alias["alias_email"], _imbrique(alias["alias_email"], 1200), enveloppe="jean.dupont@exemple.org"))
    assert reponse.code == ACCEPTE
    assert stalwart.remises == []


@pytest.mark.parametrize("genre", ["imbrique", "lignes", "en-tete"])
def test_message_illisible_annonce_au_titulaire(client_stalwart, stalwart, alias, smtp, avis_non_remis, genre):
    debut = f"From: {CORRESPONDANT}\r\nTo: {alias['alias_email']}\r\nSubject: x\r\n".encode()
    brut = {
        "imbrique": _imbrique(alias["alias_email"], 1200),
        "lignes": debut + b"\r\n" + b"a\r\n" * 2_200_001,
        "en-tete": debut + b"X-Note: " + b"\r\n ".join([b"a" * 900] * 1300) + b"\r\n\r\nx\r\n",
    }[genre]
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="jean.dupont@exemple.org")).code == ACCEPTE
    assert stalwart.remises == []
    assert [avise for _, avise in avis_non_remis] == [alias["alias_email"]]


def test_avis_de_message_illisible_un_par_jour_et_jamais_pour_un_bloque(client_stalwart, stalwart, alias, smtp, avis_non_remis, db):
    from app.models.alias import Alias
    from app.services import sender_block_service

    def recu(auteur):
        brut = _imbrique(alias["alias_email"], 1200).replace(CORRESPONDANT.encode(), auteur)
        assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="autre@exemple.org")).code == ACCEPTE
        db.expire_all()
        return len(avis_non_remis), db.query(Alias).one().undelivered_count or 0

    sender_block_service.add_block(db, db.query(Alias).one(), "bloque@exemple.org")
    db.commit()
    assert recu(b"Un Autre <bloque@exemple.org>") == (0, 0)
    assert recu(b"Jean <jean.dupont@exemple.org>") == (1, 1)
    assert recu(b"Jeanne <jeanne@exemple.org>") == (1, 2)


def _illisible(destinataire, auteur="jean.dupont@exemple.org", avant=b""):
    return avant + f"From: {auteur}\r\nTo: {destinataire}\r\nSubject: x\r\n\r\n".encode() + b"a\r\n" * 2_200_001


def _non_remis(db):
    db.expire_all()
    alias = db.query(Alias).one()
    return alias.undelivered_count or 0, alias.blocked_count or 0


def test_expediteur_bloque_cache_loin_dans_les_en_tetes_ne_declenche_rien(client_stalwart, stalwart, alias, smtp, avis_non_remis, db):
    from app.services import sender_block_service

    sender_block_service.add_block(db, db.query(Alias).one(), "bloque@exemple.org")
    db.commit()
    loin = b"X-Note: " + b"\r\n ".join([b"a" * 900] * 90) + b"\r\n"
    brut = _illisible(alias["alias_email"], "bloque@exemple.org", loin)
    assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe="autre@exemple.org")).code == ACCEPTE
    assert (avis_non_remis, _non_remis(db)) == ([], (0, 1))


@pytest.mark.parametrize("resultats, score", [(RESULTATS_ECHEC, None), (RESULTATS_OK, "spam, score=30.0")])
def test_message_perdu_usurpe_ou_indesirable_sans_avis(client_stalwart, stalwart, alias, smtp, avis_non_remis, db, resultats, score):
    brut = _illisible(alias["alias_email"])
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=resultats, score_spam=score, enveloppe="jean.dupont@exemple.org")).code == ACCEPTE
    assert (avis_non_remis, _non_remis(db)) == ([], (0, 1))


@pytest.mark.parametrize("auteur", ["a@exemple.org\r\nFrom: b@exemple.org", "x" * 3000 + " <jean.dupont@exemple.org>", "a@exemple.org, b@exemple.org"])
def test_message_perdu_d_un_auteur_illisible_compte_sans_avis(client_stalwart, stalwart, alias, smtp, avis_non_remis, db, auteur):
    brut = _illisible(alias["alias_email"], auteur)
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_NEUTRES, enveloppe="jean.dupont@exemple.org")).code == ACCEPTE
    assert (avis_non_remis, _non_remis(db)) == ([], (1, 0))


def test_avis_en_panne_garde_la_place_du_jour(client_stalwart, stalwart, alias, smtp, monkeypatch, db):
    from app.services import email_service, stalwart_service

    envois = []

    def prevenir(*avis):
        envois.append(avis)
        if len(envois) == 1:
            raise stalwart_service.SendError("panne")

    monkeypatch.setattr(email_service, "send_forward_undelivered", prevenir)
    for auteur in ("a@exemple.org", "b@exemple.org", "c@exemple.org"):
        brut = _illisible(alias["alias_email"], auteur)
        assert livrer(smtp, livraison(alias["alias_email"], brut, enveloppe=auteur)).code == ACCEPTE
    assert (len(envois), _non_remis(db)) == (2, (3, 0))


@pytest.mark.parametrize("panne, code, copies", [(False, ACCEPTE, 1), (True, DIFFERE, 0)])
def test_message_illisible_a_une_adresse_de_service_remis_a_l_equipe(client_stalwart, stalwart, smtp, monkeypatch, panne, code, copies):
    from app.core import config

    boite = "postmaster@mx.veilix-tests.fr"
    monkeypatch.setattr(config, "ROLE_MAILBOX", boite)
    if panne:
        stalwart.pannes.append(smtplib.SMTPServerDisconnected("coupure"))
    destinataire = f"abuse@{DOMAINE_ALIAS}"
    assert livrer(smtp, livraison(destinataire, _illisible(destinataire), enveloppe="jean.dupont@exemple.org")).code == code
    remises = stalwart.envoyes_a(boite)
    assert len(remises) == copies
    for remise in remises:
        assert b"From: jean.dupont@exemple.org" in remise.pieces()["message.eml"]


def test_equipe_et_titulaire_servis_une_seule_fois_malgre_une_panne(client_stalwart, stalwart, alias, smtp, monkeypatch, avis_non_remis, db):
    from app.core import config

    boite = "postmaster@mx.veilix-tests.fr"
    monkeypatch.setattr(config, "ROLE_MAILBOX", boite)
    adresse = alias["alias_email"]
    destinataires = [adresse, adresse.upper(), f"abuse@{DOMAINE_ALIAS}", f"Abuse@{DOMAINE_ALIAS}"]
    envoi = livraison([adresse], _illisible(adresse), enveloppe="jean.dupont@exemple.org")
    envoi.destinataires = destinataires
    stalwart.pannes.append(smtplib.SMTPServerDisconnected("coupure"))
    assert livrer(smtp, envoi).code == DIFFERE
    assert (len(stalwart.envoyes_a(boite)), len(avis_non_remis), _non_remis(db)) == (0, 0, (0, 0))
    assert livrer(smtp, envoi).code == ACCEPTE
    assert (len(stalwart.envoyes_a(boite)), len(avis_non_remis), _non_remis(db)) == (1, 1, (1, 0))
    assert livrer(smtp, envoi).code == ACCEPTE
    assert len(stalwart.envoyes_a(boite)) == 1


def test_message_lisible_a_une_adresse_de_service_remis_une_seule_fois(client_stalwart, stalwart, smtp, monkeypatch):
    from app.core import config

    boite = "postmaster@mx.veilix-tests.fr"
    monkeypatch.setattr(config, "ROLE_MAILBOX", boite)
    destinataire = f"abuse@{DOMAINE_ALIAS}"
    premier, second = (livraison(destinataire, message_brut(destinataire)) for _ in range(2))
    for envoi in (premier, premier, second):
        assert livrer(smtp, envoi).code == ACCEPTE
    assert len(stalwart.envoyes_a(boite)) == 2


@pytest.mark.parametrize("resultats, avis", [(RESULTATS_OK, 1), (RESULTATS_ECHEC, 0), (None, 0)])
def test_reponse_illisible_annoncee_seulement_a_son_auteur_authentifie(client_stalwart, stalwart, alias, smtp, monkeypatch, resultats, avis):
    from app.services import email_service

    prevenus = []
    monkeypatch.setattr(email_service, "send_reply_undelivered", lambda *mots: prevenus.append(mots))
    transferer(smtp, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    resultats = resultats and resultats.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    brut = _illisible(adresse_de_reponse, ADRESSE_REELLE)
    assert livrer(smtp, livraison(adresse_de_reponse, brut, enveloppe=ADRESSE_REELLE, resultats=resultats)).code == ACCEPTE
    assert len(prevenus) == avis


@pytest.mark.parametrize("brut, attendu", [
    (b"Subject: x\r\nFrom: Jean <Jean@Exemple.org>\r\n\r\nFrom: autre@exemple.org\r\n", "jean@exemple.org"),
    (b"Subject: x\nFrom: jean@exemple.org\n\ncorps", "jean@exemple.org"),
    (b"Subject: x\rFrom:\r jean@exemple.org\r\n\r\ncorps", "jean@exemple.org"),
    (b"X: " + b"a" * 70_000 + b"\r\nFROM : a@exemple.org\r\n\r\n", "a@exemple.org"),
    (b"From: a@exemple.org\r\nFrom: b@exemple.org\r\n\r\n", ""),
    (b"From: " + b"a" * 3000 + b"@exemple.org\r\n\r\n", ""),
    (b"X-From: a@exemple.org\r\n\r\n", None),
    (b"", None),
])
def test_expediteur_affiche_lu_sans_analyser_le_message(brut, attendu):
    from app.services import stalwart_service

    assert stalwart_service.outline("", [], brut).from_address == attendu


@pytest.mark.parametrize("brut", [b"From: a@b.fr\r\n" * 2_700_000, b"\r" * 40_000_000, b"X: " + b"from" * 10_000_000, b"From:" + b"\r\n a" * 10_000_000], ids=["From", "retours", "mots", "suite"])
def test_expediteur_affiche_lu_en_temps_borne(brut):
    from app.services import stalwart_service

    debut = time.process_time()
    stalwart_service.outline("a@b.fr", ["c@d.fr"], brut)
    assert time.process_time() - debut < 6


def test_message_a_trop_de_parties_abandonne_sans_analyse(client_stalwart, stalwart, alias, smtp, avis_non_remis):
    debut = time.monotonic()
    reponse = livrer(smtp, livraison(alias["alias_email"], _milliers_de_parties(alias["alias_email"], 50000), enveloppe="jean.dupont@exemple.org"))
    assert reponse.code == ACCEPTE
    assert stalwart.remises == []
    assert time.monotonic() - debut < 5


def test_piece_jointe_message_aux_en_tetes_8_bits_invalides_transferee(client_stalwart, stalwart, alias, smtp):
    interne = b"From: \xff\xfe Jean <jean@exemple.org>\r\nTo: \xc3\x28 <x@exemple.org>\r\nSubject: interne\r\n\r\ncorps\r\n"
    brut = (
        f"From: {CORRESPONDANT}\r\nTo: {alias['alias_email']}\r\nSubject: Message joint\r\nMIME-Version: 1.0\r\n"
        'Content-Type: multipart/mixed; boundary="m"\r\n\r\n--m\r\nContent-Type: text/plain\r\n\r\nvoir piece jointe\r\n'
        "--m\r\nContent-Type: message/rfc822\r\n\r\n"
    ).encode() + interne + b"\r\n--m--\r\n"
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    assert len(stalwart.remises) == 1


@pytest.mark.parametrize("encodage, corps", [
    ("base64", base64.b64encode(b"From: Jean <jean@exemple.org>\r\nSubject: interne\r\n\r\ncorps joint\r\n").decode()),
    ("quoted-printable", "From: Jean <jean@exemple.org>\r\nSubject: interne\r\n\r\ncorps=20joint\r\n"),
])
def test_piece_jointe_message_encodee_decodee(encodage, corps):
    from app.services import mime_service

    brut = (
        "From: Jean <jean@exemple.org>\r\nTo: x@alias.veilix-tests.fr\r\nSubject: s\r\nMIME-Version: 1.0\r\n"
        'Content-Type: multipart/mixed; boundary="m"\r\n\r\n--m\r\nContent-Type: text/plain\r\n\r\nvoir\r\n'
        f'--m\r\nContent-Type: message/rfc822\r\nContent-Transfer-Encoding: {encodage}\r\n'
        'Content-Disposition: attachment; filename="joint.eml"\r\n\r\n'
        f"{corps}\r\n--m--\r\n"
    ).encode()
    pieces = mime_service.parse_message(brut).attachments
    assert [(nom, b"corps joint" in contenu) for nom, contenu, _ in pieces] == [("joint.eml", True)]


@pytest.mark.parametrize("en_tete", ["Subject", "From"])
def test_en_tete_encode_avec_retour_a_la_ligne_lisible(en_tete):
    from app.services import mime_service

    mot = "=?utf-8?b?" + base64.b64encode("Jean\r\nBcc: cible@exemple.org".encode()).decode() + "?="
    valeur = f"{mot} <jean@exemple.org>" if en_tete == "From" else mot
    autre = "Subject: s" if en_tete == "From" else "From: jean@exemple.org"
    brut = f"{en_tete}: {valeur}\r\n{autre}\r\nTo: x@alias.veilix-tests.fr\r\n\r\ncorps\r\n".encode()
    lu = mime_service.parse_message(brut)
    valeur_lue = lu.from_header if en_tete == "From" else lu.subject
    assert "\r" not in valeur_lue and "\n" not in valeur_lue and "Jean" in valeur_lue

