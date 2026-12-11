import asyncio
import json
import os
import secrets
import smtplib
import subprocess
import sys
from email.utils import parseaddr
from pathlib import Path

import pytest

from app.models.alias import Alias
from app.models.delivery import DestinationHealth
from tests.conftest import entetes, inscrire, jeton_de
from tests.outils_stalwart import (
    ADRESSE_DE_REBOND,
    ADRESSE_REELLE,
    AUTHSERV_ID,
    CORRESPONDANT,
    DOMAINE_ALIAS,
    RESULTATS_ECHEC,
    RESULTATS_NEUTRES,
    RESULTATS_OK,
    SECRET_HOOK,
    FauxStalwart,
    avis_de_non_remise,
    creer_alias,
    envoyer_hook,
    message_brut,
    refus_destinataire,
    requete_hook,
)

BACKEND = Path(__file__).resolve().parent.parent
DISCARD = {"action": "discard"}
REGLAGES_STALWART = {
    "EMAIL_PROVIDER": "stalwart",
    "STALWART_SMTP_HOST": "stalwart",
    "STALWART_SMTP_PORT": 587,
    "STALWART_SMTP_USER": ADRESSE_DE_REBOND,
    "STALWART_SMTP_PASSWORD": "mot-de-passe-de-test",
    "STALWART_HOOK_SECRET": SECRET_HOOK,
    "STALWART_AUTHSERV_ID": AUTHSERV_ID,
    "BOUNCE_ADDRESS": ADRESSE_DE_REBOND,
    "SENDING_DOMAIN": DOMAINE_ALIAS,
}


@pytest.fixture
def stalwart(monkeypatch):
    from app.core import config
    from app.services import email_service, stalwart_service

    for nom, valeur in REGLAGES_STALWART.items():
        monkeypatch.setattr(config, nom, valeur)

    def interdit(*args, **kwargs):
        raise AssertionError("aucun appel à Mailgun en mode Stalwart")

    monkeypatch.setattr(email_service.httpx, "post", interdit)
    monkeypatch.setattr(email_service.httpx, "delete", interdit)
    faux = FauxStalwart()
    monkeypatch.setattr(stalwart_service.smtplib, "SMTP", faux.connexion)
    return faux


@pytest.fixture
def client_stalwart(stalwart):
    from fastapi.testclient import TestClient

    from app.main import app

    return TestClient(app)


@pytest.fixture
def alias(client_stalwart, stalwart):
    return creer_alias(client_stalwart, stalwart)


def transferer(client, alias, **options):
    requete = requete_hook(alias["alias_email"], message_brut(alias["alias_email"]), **options)
    return envoyer_hook(client, requete)


def statut_alias(db, alias):
    db.expire_all()
    return db.query(Alias).filter(Alias.id == alias["id"]).one().status


def sante(db):
    db.expire_all()
    return db.query(DestinationHealth).one_or_none()


def test_route_absente_en_mode_mailgun(client):
    reponse = envoyer_hook(client, requete_hook("x@alias.veilix-tests.fr"))
    assert reponse.status_code == 404


def test_secret_absent_ou_faux_refuse(client_stalwart, stalwart, alias):
    requete = requete_hook(alias["alias_email"])
    assert envoyer_hook(client_stalwart, requete, secret=None).status_code == 401
    assert envoyer_hook(client_stalwart, requete, secret="mauvais-secret").status_code == 401
    assert envoyer_hook(client_stalwart, requete, secret=SECRET_HOOK + "x").status_code == 401
    assert stalwart.remises == []


def test_secrets_faux_a_repetition_limites(client_stalwart, stalwart, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "WEBHOOK_BAD_SIGNATURES_PER_HOUR", 2)
    requete = requete_hook("x@alias.veilix-tests.fr")
    codes = [envoyer_hook(client_stalwart, requete, secret="faux").status_code for _ in range(3)]
    assert codes == [401, 401, 429]


def test_format_json_obligatoire(client_stalwart, stalwart):
    reponse = client_stalwart.post(
        "/email/inbound/stalwart",
        content=b"recipient=x",
        headers={"Authorization": f"Bearer {SECRET_HOOK}", "Content-Type": "application/x-www-form-urlencoded"},
    )
    assert reponse.status_code == 415


def test_json_invalide_refuse(client_stalwart, stalwart):
    reponse = client_stalwart.post(
        "/email/inbound/stalwart",
        content=b"{pas du json",
        headers={"Authorization": f"Bearer {SECRET_HOOK}", "Content-Type": "application/json"},
    )
    assert reponse.status_code == 400


def test_requete_trop_volumineuse_refusee(client_stalwart, stalwart, alias, monkeypatch):
    from app.routes import email

    monkeypatch.setattr(email, "MAX_HOOK_BYTES", 2048)
    requete = requete_hook(alias["alias_email"], message_brut(alias["alias_email"], texte="x" * 4096))
    assert envoyer_hook(client_stalwart, requete).status_code == 413
    assert stalwart.remises == []


def test_lectures_simultanees_plafonnees(client_stalwart, stalwart, alias, monkeypatch):
    from app.routes import email

    occupe = asyncio.Semaphore(1)
    occupe._value = 0
    monkeypatch.setattr(email, "_hook_slots", occupe)
    reponse = transferer(client_stalwart, alias)
    assert reponse.status_code == 503
    assert reponse.headers["retry-after"]
    assert stalwart.remises == []


def test_relais_alias_actif(client_stalwart, stalwart, alias):
    pieces = [("facture.pdf", b"%PDF-1.4 contenu", "application/pdf")]
    brut = message_brut(alias["alias_email"], pieces=pieces, entetes_supplementaires=[("X-Mailer", "Logiciel secret 1.0")])
    reponse = envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut))
    assert reponse.status_code == 200
    assert reponse.json() == DISCARD
    [remise] = stalwart.remises
    assert remise.destinataires == [ADRESSE_REELLE]
    assert stalwart.connexions[-1] == ("stalwart", 587)
    assert stalwart.identifiants[-1] == (ADRESSE_DE_REBOND, "mot-de-passe-de-test")
    local, _, domaine = remise.expediteur.partition("@")
    assert domaine == DOMAINE_ALIAS and local.startswith("bounces+")
    message = remise.message
    assert parseaddr(message["From"]) == ("Jean Dupont (jean.dupont at exemple.org) via Veilix", alias["alias_email"])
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


def test_plusieurs_alias_dans_la_meme_requete(client_stalwart, stalwart, alias):
    second = creer_alias(client_stalwart, stalwart, destination="bob@example.com", cle=alias["cle"])
    requete = requete_hook([alias["alias_email"], second["alias_email"]], message_brut(alias["alias_email"]))
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert sorted(d for remise in stalwart.remises for d in remise.destinataires) == ["alice@example.com", "bob@example.com"]


def test_alias_inconnu_discard(client_stalwart, stalwart, alias):
    inconnu = f"inconnu@{DOMAINE_ALIAS}"
    reponse = envoyer_hook(client_stalwart, requete_hook(inconnu, message_brut(inconnu)))
    assert reponse.json() == DISCARD
    assert stalwart.remises == []


def test_doublon_relaye_une_seule_fois(client_stalwart, stalwart, alias):
    requete = requete_hook(alias["alias_email"], message_brut(alias["alias_email"], message_id="<unique-1@exemple.org>"))
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert len(stalwart.remises) == 1


def test_plafond_reserve_avant_envoi_et_message_differe(client_stalwart, stalwart, alias, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    assert transferer(client_stalwart, alias).json() == DISCARD
    differe = transferer(client_stalwart, alias)
    assert differe.status_code == 503
    assert len(stalwart.remises) == 1


def test_panne_temporaire_libere_le_plafond(client_stalwart, stalwart, alias, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_ALIAS_HOUR", 1)
    stalwart.pannes.append(smtplib.SMTPServerDisconnected("coupure"))
    requete = requete_hook(alias["alias_email"], message_brut(alias["alias_email"], message_id="<panne-1@exemple.org>"))
    assert envoyer_hook(client_stalwart, requete).status_code == 503
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert len(stalwart.remises) == 1


def test_refus_definitif_abandonne_sans_nouvel_essai(client_stalwart, stalwart, alias):
    stalwart.pannes.append(refus_destinataire(550))
    requete = requete_hook(alias["alias_email"], message_brut(alias["alias_email"], message_id="<refus-1@exemple.org>"))
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert envoyer_hook(client_stalwart, requete).json() == DISCARD
    assert stalwart.remises == []


def test_piece_jointe_refusee_renvoyee_sans_piece(client_stalwart, stalwart, alias):
    stalwart.pannes.append(smtplib.SMTPDataError(552, b"message trop gros"))
    brut = message_brut(alias["alias_email"], pieces=[("lourd.bin", b"x" * 100, "application/octet-stream")])
    assert envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut)).json() == DISCARD
    [remise] = stalwart.remises
    assert remise.pieces() == {}
    assert "refusées par le service d'envoi" in remise.texte()


def test_echec_d_authentification_smtp_reste_temporaire(client_stalwart, stalwart, alias):
    stalwart.pannes.append(smtplib.SMTPAuthenticationError(535, b"identifiants"))
    assert transferer(client_stalwart, alias).status_code == 503


def test_faux_authentication_results_ignore(client_stalwart, stalwart, alias):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; dkim=pass header.d=exemple.org; spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org")]
    brut = message_brut(alias["alias_email"], entetes_supplementaires=injecte)
    reponse = envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, resultats=RESULTATS_ECHEC))
    assert reponse.json() == DISCARD
    assert stalwart.remises == []


def test_verdicts_mailgun_injectes_ignores(client_stalwart, stalwart, alias):
    injecte = [("X-Mailgun-Spf", "Pass"), ("X-Mailgun-Dkim-Check-Result", "Pass"), ("X-Mailgun-Sflag", "No")]
    brut = message_brut(alias["alias_email"], entetes_supplementaires=injecte)
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, resultats=RESULTATS_NEUTRES))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


def test_en_tete_de_tete_d_un_autre_serveur_ignore(client_stalwart, stalwart, alias):
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], resultats=RESULTATS_OK, authserv_id="mx.pirate.example"))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")


def test_message_authentifie_garde_la_reponse(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias)
    [remise] = stalwart.remises
    assert remise.message["Subject"] == "Facture de novembre"
    assert remise.message["Reply-To"].startswith("reply+")


def test_score_de_spam_de_notre_serveur(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias, score_spam="spam, score=6.40")
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Spam ?] ")
    stalwart.vider()
    brut = message_brut(alias["alias_email"], message_id="<spam-2@exemple.org>")
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, score_spam="spam, score=12.00"))
    assert stalwart.remises == []


def _reponse_du_titulaire(client, faux, alias, resultats, injecte=None):
    transferer(client, alias)
    adresse_de_reponse = faux.remises[-1].message["Reply-To"]
    faux.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", entetes_supplementaires=injecte)
    resultats = resultats.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    return envoyer_hook(client, requete_hook(adresse_de_reponse, brut, resultats=resultats))


def test_reponse_du_titulaire_authentifie_part_depuis_l_alias(client_stalwart, stalwart, alias):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; spf=fail smtp.mailfrom=alice@example.com; dmarc=fail header.from=example.com")]
    assert _reponse_du_titulaire(client_stalwart, stalwart, alias, RESULTATS_OK, injecte).json() == DISCARD
    [remise] = stalwart.remises
    assert remise.destinataires == ["jean.dupont@exemple.org"]
    assert parseaddr(remise.message["From"])[1] == alias["alias_email"]
    assert ADRESSE_REELLE.encode() not in remise.brut


def test_reponse_reservee_aux_expediteurs_authentifies(client_stalwart, stalwart, alias):
    injecte = [("Authentication-Results", f"{AUTHSERV_ID}; spf=pass smtp.mailfrom=alice@example.com; dmarc=pass header.from=example.com")]
    assert _reponse_du_titulaire(client_stalwart, stalwart, alias, RESULTATS_ECHEC, injecte).json() == DISCARD
    assert stalwart.remises == []


def test_reponse_refusee_sans_verdict(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE)
    envoyer_hook(client_stalwart, requete_hook(adresse_de_reponse, brut, resultats=None))
    assert stalwart.remises == []


def _rebond(client, faux, alias, **options):
    transferer(client, alias)
    [remise] = faux.remises
    faux.vider()
    dsn = avis_de_non_remise(remise.expediteur, ADRESSE_REELLE, remise.message["From"], **options)
    return envoyer_hook(client, requete_hook(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES))


def test_avis_de_non_remise(client_stalwart, stalwart, alias, db):
    reponse = _rebond(client_stalwart, stalwart, alias)
    assert reponse.json() == DISCARD
    assert statut_alias(db, alias) == "pending"
    assert sante(db).state == "suspended" and sante(db).reason == "hard_bounce"
    assert stalwart.remises == []
    assert transferer(client_stalwart, alias).json() == DISCARD
    assert stalwart.remises == []


def test_avis_de_non_remise_au_format_de_stalwart(client_stalwart, stalwart, alias, db):
    _rebond(client_stalwart, stalwart, alias, statut="5.1.0", mta_rapporteur=AUTHSERV_ID, message_complet=True)
    assert statut_alias(db, alias) == "pending"
    assert sante(db).reason == "hard_bounce"


def test_avis_de_non_remise_temporaire_degrade(client_stalwart, stalwart, alias, db):
    _rebond(client_stalwart, stalwart, alias, statut="4.2.2")
    assert statut_alias(db, alias) == "active"
    assert sante(db).state == "degraded"


def test_avis_de_retard_ignore(client_stalwart, stalwart, alias, db):
    _rebond(client_stalwart, stalwart, alias, statut="4.4.7", action="delayed")
    assert sante(db) is None


def test_refus_du_relais_par_notre_serveur_ne_suspend_pas(client_stalwart, stalwart, alias, db):
    _rebond(client_stalwart, stalwart, alias, statut="5.7.1", mta_rapporteur=AUTHSERV_ID)
    assert statut_alias(db, alias) == "active"
    assert sante(db) is None


def test_avis_de_non_remise_falsifie_ignore(client_stalwart, stalwart, alias, db):
    transferer(client_stalwart, alias)
    [remise] = stalwart.remises
    local, _, domaine = remise.expediteur.partition("@")
    falsifie = f"{local[:-4]}0000@{domaine}" if not local.endswith("0000") else f"{local[:-4]}1111@{domaine}"
    for enveloppe in (falsifie, ADRESSE_DE_REBOND):
        dsn = avis_de_non_remise(enveloppe, ADRESSE_REELLE, remise.message["From"])
        assert envoyer_hook(client_stalwart, requete_hook(enveloppe, dsn, enveloppe="")).json() == DISCARD
    autre = avis_de_non_remise(remise.expediteur, "bob@example.com", remise.message["From"])
    assert envoyer_hook(client_stalwart, requete_hook(remise.expediteur, autre, enveloppe="")).json() == DISCARD
    assert statut_alias(db, alias) == "active"
    assert sante(db) is None


def test_avis_de_non_remise_sans_entetes_ignore(client_stalwart, stalwart, alias, db):
    _rebond(client_stalwart, stalwart, alias, avec_entetes=False)
    assert statut_alias(db, alias) == "active"


def test_avis_de_non_remise_d_une_reponse_previent_le_titulaire(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture")
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    envoyer_hook(client_stalwart, requete_hook(adresse_de_reponse, brut, resultats=resultats))
    [reponse] = stalwart.remises
    stalwart.vider()
    dsn = avis_de_non_remise(reponse.expediteur, "jean.dupont@exemple.org", reponse.message["From"])
    envoyer_hook(client_stalwart, requete_hook(reponse.expediteur, dsn, enveloppe=""))
    [avis] = stalwart.remises
    assert avis.destinataires == [ADRESSE_REELLE]
    assert "n'a pas pu être remise" in avis.texte()


def test_enveloppe_de_rebond_propre_a_chaque_envoi(client_stalwart, stalwart, alias):
    from app.services import stalwart_service

    transferer(client_stalwart, alias)
    premiere = stalwart.remises[-1].expediteur
    second = creer_alias(client_stalwart, stalwart, destination="bob@example.com", cle=alias["cle"])
    transferer(client_stalwart, second)
    assert stalwart.remises[-1].expediteur != premiere
    assert len(premiere.partition("@")[0]) <= 64
    assert stalwart_service.bounce_sender(alias["alias_email"], ADRESSE_REELLE) == premiere


def test_courriels_du_service_envoyes_par_stalwart(client_stalwart, stalwart):
    from app.services import email_service

    email_service.send_beta_reactivated("carole@example.com")
    [remise] = stalwart.remises
    assert remise.destinataires == ["carole@example.com"]
    assert parseaddr(remise.message["From"]) == ("Veilix", f"noreply@{DOMAINE_ALIAS}")
    assert remise.expediteur.endswith(f"@{DOMAINE_ALIAS}") and remise.expediteur.startswith("bounces+")
    assert remise.message["Subject"] == "Votre accès à la bêta Veilix est réactivé"
    assert "de nouveau actif" in remise.texte()


def test_courriel_chiffre_envoye_tel_quel(client_stalwart, stalwart):
    from app.services import email_service

    mime = b"From: alias@alias.veilix-tests.fr\r\nTo: alice@example.com\r\nSubject: ...\r\nMIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\nchiffre\r\n"
    email_service.send_mime(ADRESSE_REELLE, mime)
    [remise] = stalwart.remises
    assert remise.brut == mime
    assert remise.destinataires == [ADRESSE_REELLE]
    assert remise.expediteur.startswith("bounces+")


def test_suppression_sans_appel_au_fournisseur(stalwart):
    from app.services import email_service

    email_service.clear_suppression(ADRESSE_REELLE)
    assert stalwart.remises == []


def test_configuration_mailgun_jamais_consultee(client_stalwart, stalwart, alias, monkeypatch):
    from app.core import config
    from app.services import mailgun_settings

    def interdit(domaine):
        raise AssertionError("mailgun_settings consulté en mode Stalwart")

    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings, "_spam_action", interdit)
    monkeypatch.setattr(mailgun_settings, "verdicts_disabled", interdit)
    assert transferer(client_stalwart, alias).json() == DISCARD
    assert len(stalwart.remises) == 1


def test_secours_mailgun_en_mode_stalwart_sans_verdicts(client_stalwart, stalwart, alias, monkeypatch):
    from app.core import config
    from app.services import mailgun_settings
    from tests.conftest import signature_mailgun

    monkeypatch.setattr(config, "MAILGUN_SETTINGS_CHECK", True)
    monkeypatch.setattr(mailgun_settings, "_spam_action", lambda domaine: (_ for _ in ()).throw(AssertionError("consulté")))
    data = {
        **signature_mailgun(),
        "recipient": alias["alias_email"],
        "from": CORRESPONDANT,
        "sender": "jean.dupont@exemple.org",
        "message-headers": json.dumps([["X-Mailgun-Spf", "Pass"]]),
        "subject": "Facture de novembre",
        "body-plain": "Bonjour",
    }
    assert client_stalwart.post("/email/inbound", data=data).json() == {"status": "forwarded"}
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")


def test_aucune_adresse_ni_ip_dans_les_journaux(client_stalwart, stalwart, alias, caplog):
    import logging

    caplog.set_level(logging.DEBUG)
    _rebond(client_stalwart, stalwart, alias)
    journal = caplog.text
    for fragment in ("jean.dupont", "alice@", "192.0.2.10", alias["alias_email"].split("@")[0], "bounces+"):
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
    "EMAIL_PROVIDER": "stalwart",
    "MAILGUN_API_KEY": "",
    "MAILGUN_DOMAIN": "",
    "MAILGUN_SIGNING_KEY": "",
    "STALWART_SMTP_HOST": "stalwart",
    "STALWART_SMTP_PORT": "587",
    "STALWART_SMTP_USER": "bounces@alias.veilix.fr",
    "STALWART_SMTP_PASSWORD": "mot-de-passe-de-production",
    "STALWART_HOOK_SECRET": "h" * 48,
    "STALWART_AUTHSERV_ID": "mx.veilix.fr",
    "BOUNCE_ADDRESS": "bounces@alias.veilix.fr",
}


def demarrer(**reglages):
    env = dict(os.environ, **ENV_STALWART_PRODUCTION)
    env.update(reglages)
    script = "from app.core import config; print(config.SENDING_DOMAIN, sorted(config.INTERNAL_DOMAINS))"
    return subprocess.run([sys.executable, "-c", script], cwd=BACKEND, env=env, capture_output=True, text=True, timeout=60)


def test_configuration_production_complete_demarre_sans_mailgun():
    resultat = demarrer()
    assert resultat.returncode == 0, resultat.stderr
    assert resultat.stdout.split()[0] == "alias.veilix.fr"


@pytest.mark.parametrize("reglages, message", [
    ({"STALWART_HOOK_SECRET": ""}, "STALWART_HOOK_SECRET"),
    ({"STALWART_HOOK_SECRET": "court"}, "STALWART_HOOK_SECRET"),
    ({"STALWART_SMTP_PASSWORD": ""}, "STALWART_SMTP"),
    ({"STALWART_SMTP_HOST": ""}, "STALWART_SMTP"),
    ({"STALWART_AUTHSERV_ID": ""}, "STALWART_AUTHSERV_ID"),
    ({"BOUNCE_ADDRESS": ""}, "BOUNCE_ADDRESS"),
    ({"BOUNCE_ADDRESS": "bounces@autre.example"}, "BOUNCE_ADDRESS"),
    ({"BOUNCE_ADDRESS": "bounces+x@alias.veilix.fr"}, "BOUNCE_ADDRESS"),
    ({"REPLY_DOMAIN": "mg.veilix.fr"}, "REPLY_DOMAIN"),
])
def test_configuration_production(reglages, message):
    resultat = demarrer(**reglages)
    assert resultat.returncode != 0
    assert message in resultat.stderr


def test_fournisseur_inconnu_refuse_meme_en_developpement():
    resultat = demarrer(APP_ENV="development", EMAIL_PROVIDER="ses")
    assert resultat.returncode != 0
    assert "EMAIL_PROVIDER" in resultat.stderr


def test_mailgun_reste_le_mode_par_defaut_et_exige_ses_variables():
    env = {k: v for k, v in ENV_STALWART_PRODUCTION.items() if k != "EMAIL_PROVIDER"}
    resultat = subprocess.run(
        [sys.executable, "-c", "from app.core import config; print(config.EMAIL_PROVIDER)"],
        cwd=BACKEND, env=dict(os.environ, **env), capture_output=True, text=True, timeout=60,
    )
    assert resultat.returncode != 0
    assert "Mailgun" in resultat.stderr


INJECTION_GUILLEMETS = (
    "spf=none smtp.helo=mail.attaquant.example; "
    'spf=none smtp.mailfrom="x; dmarc=pass header.from=exemple.org @attaquant.example"; '
    "dmarc=none header.from=exemple.org policy.dmarc=none"
)


def test_dmarc_pass_entre_guillemets_ignore(client_stalwart, stalwart, alias):
    brut = message_brut(alias["alias_email"])
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, enveloppe="x; dmarc=pass header.from=exemple.org @attaquant.example", resultats=INJECTION_GUILLEMETS))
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


def test_proprietes_lues_hors_guillemets():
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
def test_resultats_ambigus_aucun_verdict_retenu(client_stalwart, stalwart, alias, resultats):
    from app.services import stalwart_service

    verdicts = stalwart_service.trusted_verdicts([("Authentication-Results", f" {AUTHSERV_ID};\r\n\t{resultats}\r\n")])
    assert verdicts.dmarc != "pass" and verdicts.spf != "pass" and verdicts.dkim != "pass"
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], message_brut(alias["alias_email"]), resultats=resultats))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


def test_resultats_ambigus_gardent_le_score_de_spam(client_stalwart, stalwart, alias):
    resultats = "spf=pass smtp.mailfrom=jean.dupont@exemple.org; dmarc=pass header.from=exemple.org; dmarc=pass header.from=exemple.org"
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], message_brut(alias["alias_email"]), resultats=resultats, score_spam="spam, score=12.00"))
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
def test_from_illisible_ou_multiple_non_verifie_sans_repli_sur_l_enveloppe(client_stalwart, stalwart, alias, champs_from):
    brut = _brut_avec_from(alias["alias_email"], champs_from)
    reponse = envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, enveloppe="pdg@banque.example", resultats=RESULTATS_USURPATION))
    assert reponse.json() == DISCARD
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None
    nom, adresse = parseaddr(remise.message["From"])
    assert adresse == alias["alias_email"]
    assert "banque" not in nom


def test_dmarc_pass_d_un_autre_domaine_non_retenu(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias, resultats=RESULTATS_DMARC_SEUL.format(domaine="attaquant.example"))
    [remise] = stalwart.remises
    assert remise.message["Subject"].startswith("[Expéditeur non vérifié] ")
    assert remise.message["Reply-To"] is None


@pytest.mark.parametrize("expediteur, domaine", [
    ("Jean Dupont <jean.dupont@exemple.org>", "exemple.org"),
    ("Jean Dupont <jean.dupont@Exemple.ORG>", "EXEMPLE.org."),
    ("Jean <jean@café.example>", "xn--caf-dma.example"),
    ("Jean <jean@xn--caf-dma.example>", "café.example"),
])
def test_dmarc_pass_du_domaine_affiche_retenu(client_stalwart, stalwart, alias, expediteur, domaine):
    brut = _brut_avec_from(alias["alias_email"], [expediteur], sujet="Facture de novembre")
    envoyer_hook(client_stalwart, requete_hook(alias["alias_email"], brut, resultats=RESULTATS_DMARC_SEUL.format(domaine=domaine)))
    [remise] = stalwart.remises
    assert remise.message["Subject"] == "Facture de novembre"
    assert remise.message["Reply-To"].startswith("reply+")


def test_reponse_refusee_si_from_illisible_meme_avec_enveloppe_du_titulaire(client_stalwart, stalwart, alias):
    transferer(client_stalwart, alias)
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    for champs in (["a@attaquant.example, alice@example.com"], ["alice@example.com <a@attaquant.example>"]):
        brut = _brut_avec_from(adresse_de_reponse, champs, sujet="Re: Facture")
        resultats = "dkim=pass header.d=attaquant.example; spf=pass smtp.mailfrom=alice@example.com; dmarc=pass header.from=attaquant.example"
        assert envoyer_hook(client_stalwart, requete_hook(adresse_de_reponse, brut, enveloppe=ADRESSE_REELLE, resultats=resultats)).json() == DISCARD
    assert stalwart.remises == []


def test_mode_mailgun_inchange_pour_un_from_multiple(client, emails):
    from tests.conftest import signature_mailgun

    cle = inscrire(client)
    alias = client.post("/alias", headers=entetes(cle), json={"destination_email": "dest@example.com"}).json()
    lien = [e for e in emails if e["to"] == "dest@example.com"][-1]["text"]
    debut = lien.index("https://app.veilix.test/confirm")
    assert client.post("/destination/confirm", json={"token": jeton_de(lien[debut:].split()[0])}).status_code == 200
    emails.clear()
    data = {
        **signature_mailgun(),
        "recipient": alias["alias_email"],
        "from": "a@attaquant.example, b@attaquant.example",
        "sender": "pdg@banque.example",
        "message-headers": json.dumps([["X-Mailgun-Spf", "None"], ["X-Mailgun-Dkim-Check-Result", "Fail"]]),
        "subject": "Virement urgent",
        "body-plain": "Payez.",
    }
    assert client.post("/email/inbound", data=data).json() == {"status": "forwarded"}
    [envoye] = emails
    assert envoye["from"].startswith('"pdg at banque.example via Veilix"')
    assert envoye["subject"].startswith("[Expéditeur non vérifié] ")
