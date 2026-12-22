import time
from datetime import datetime, timedelta

import pytest

from app.models.alias import Alias
from app.models.relay_copy import RelayCopy
from tests.outils_stalwart import ADRESSE_REELLE, AUTHSERV_ID, RESULTATS_NEUTRES, RESULTATS_OK, avis_de_non_remise, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

PDF = ("facture.pdf", b"%PDF-1.4 contenu", "application/pdf")
MEGA = 1_000_000

DIAGNOSTICS_HOSTILES = {
    "une seule ligne sans arobase": "x" * MEGA,
    "mots longs sans arobase": " ".join(["a" * 990] * 1000),
    "traits d'union": "a-" * (MEGA // 2),
    "points": "a." * (MEGA // 2),
    "arobases": "@" * MEGA,
    "deux-points": "a:" * (MEGA // 2),
}


@pytest.mark.parametrize("nom", sorted(DIAGNOSTICS_HOSTILES))
def test_masquage_du_diagnostic_en_temps_borne(nom):
    from app.services import stalwart_service

    valeur = DIAGNOSTICS_HOSTILES[nom]
    debut = time.perf_counter()
    masque = stalwart_service._masked_diagnostic(valeur)
    duree = time.perf_counter() - debut
    assert duree < 0.25, f"{nom} : {duree:.3f} s"
    assert len(masque) <= stalwart_service.DIAGNOSTIC_LENGTH


def test_masquage_du_bloc_de_diagnostic_en_temps_borne():
    from email.message import Message

    from app.services import stalwart_service

    bloc = Message()
    bloc["Diagnostic-Code"] = "smtp; " + "x" * MEGA
    debut = time.perf_counter()
    stalwart_service._diagnostic(bloc)
    assert time.perf_counter() - debut < 0.25


@pytest.mark.parametrize("taille", [80_000, MEGA])
def test_avis_au_diagnostic_long_traite_en_temps_borne(client_stalwart, stalwart, alias, smtp, taille):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    stalwart.vider()
    dsn = avis_de_non_remise(remise.expediteur, ADRESSE_REELLE, remise.message["From"])
    dsn = dsn.replace(b"utilisateur inconnu", b"x" * taille)
    debut = time.monotonic()
    assert livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert time.monotonic() - debut < 1


@pytest.mark.parametrize("brut, interdits", [
    ("smtp; 550 5.1.1 user jean.dupont unknown (host mx1.famille-dupont.fr said: no such user jean.dupont)", ["famille-dupont.fr", "jean.dupont"]),
    ("<camille.titulaire-l1@example.com>: host mx-interne-l1.example.com[203.0.113.77] said: 550 5.1.1 User unknown queue-id=QID-L1-AB12CD (in reply to RCPT TO command)", ["camille", "example.com", "mx-interne-l1", "203.0.113.77", "QID-L1-AB12CD"]),
])
def test_diagnostic_journalise_sans_hote_ni_identifiant(brut, interdits):
    from app.services import stalwart_service

    masque = stalwart_service._masked_diagnostic(brut)
    assert "550 5.1.1" in masque
    for interdit in interdits:
        assert interdit not in masque


def test_diagnostic_tronque_sans_fragment_d_adresse():
    from app.services import stalwart_service

    masque = stalwart_service._masked_diagnostic("550 5.1.1 " + "mot " * 300 + "jean.dupont@exemple.org")
    assert "jean" not in masque and "exemple" not in masque


def test_diagnostic_journalise_par_le_chemin_reel_sans_hote(client_stalwart, stalwart, alias, smtp, caplog):
    transferer(smtp, alias)
    [remise] = stalwart.remises
    stalwart.vider()
    dsn = avis_de_non_remise(remise.expediteur, ADRESSE_REELLE, remise.message["From"]).replace(b"utilisateur inconnu", b"user alice unknown (host mx1.famille-dupont.fr said: queued as QID-L1-AB12CD) queue-id=QID-L1-AB12CD")
    with caplog.at_level("WARNING", logger="veilix.stalwart"):
        assert livrer(smtp, livraison(remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert "Avis de non-remise reçu" in caplog.text
    assert "famille-dupont" not in caplog.text and "queue-id=QID-L1-AB12CD" not in caplog.text


def _repondre(smtp, stalwart, alias):
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]))).code == ACCEPTE
    adresse_de_reponse = stalwart.remises[-1].message["Reply-To"]
    stalwart.vider()
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture")
    assert livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    stalwart.vider()
    return reponse


@pytest.mark.parametrize("statut", ["5.6.0", "5.7.1"])
def test_correspondant_ne_peut_pas_forger_un_avis_au_nom_de_notre_serveur(client_stalwart, stalwart, alias, smtp, db, statut):
    reponse = _repondre(smtp, stalwart, alias)
    db.query(RelayCopy).update({RelayCopy.expires_at: datetime.utcnow() - timedelta(seconds=1)})
    db.commit()
    avis = avis_de_non_remise(reponse.expediteur, "jean.dupont@exemple.org", reponse.message["From"], statut=statut, mta_rapporteur=AUTHSERV_ID, message_id="<invente@exemple.org>")
    requete = livraison(reponse.expediteur, avis, enveloppe="jean.dupont@exemple.org", resultats=RESULTATS_OK)
    assert livrer(smtp, requete).code == ACCEPTE
    assert stalwart.envoyes_a(ADRESSE_REELLE) == []
    assert [remise for remise in stalwart.remises if remise.expediteur.startswith("direct+")] == []


def test_refus_de_notre_serveur_toujours_reconnu(client_stalwart, stalwart, alias, smtp):
    brut = message_brut(alias["alias_email"], pieces=[PDF], message_id="<refus@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut="5.6.0", mta_rapporteur=AUTHSERV_ID, message_id=remise.message["Message-ID"])
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")]


@pytest.mark.parametrize("expediteur", ['"Dupont, Hélène" <jean.dupont@exemple.org>', '"Hélène: équipe <ventes>" <jean.dupont@exemple.org>'])
def test_refus_du_relais_reconnu_meme_avec_un_nom_accentue_a_virgule(client_stalwart, stalwart, alias, smtp, db, expediteur):
    brut = message_brut(alias["alias_email"], expediteur=expediteur, pieces=[PDF], message_id="<virgule@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    [adresse] = remise.message["From"].addresses
    assert adresse.addr_spec.startswith("reply+") and adresse.addr_spec == remise.message["Reply-To"]
    stalwart.vider()
    entete_from = next(ligne for ligne in remise.brut.split(b"\r\n\r\n")[0].replace(b"\r\n ", b" ").split(b"\r\n") if ligne.lower().startswith(b"from:"))
    origine = entete_from.split(b":", 1)[1].strip().decode()
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], origine, statut="5.6.0", mta_rapporteur=AUTHSERV_ID, message_id=remise.message["Message-ID"])
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert [r for r in stalwart.remises if r.expediteur.startswith("direct+")]


@pytest.mark.parametrize("valeur, attendue", [
    ("Dupont, =?utf-8?q?H=C3=A9l=C3=A8ne?= (jean.dupont at exemple.org) via Veilix <a1@alias.veilix-tests.fr>", "a1@alias.veilix-tests.fr"),
    ('"Jean" <A1@Alias.Veilix-Tests.fr>', "a1@alias.veilix-tests.fr"),
    ("a1@alias.veilix-tests.fr", "a1@alias.veilix-tests.fr"),
    ("", ""),
    ("<a@b.fr>, <c@d.fr>", ""),
])
def test_origine_lue_dans_l_en_tete_renvoye(valeur, attendue):
    from email import message_from_bytes, policy

    from app.services import stalwart_service

    renvoye = message_from_bytes(f"From: {valeur}\r\nSubject: x\r\n\r\n".encode(), policy=policy.default)
    assert stalwart_service._origin_of(renvoye) == attendue


def test_nom_affiche_accentue_a_virgule_emis_en_une_seule_adresse():
    from email import message_from_bytes, policy
    from email.utils import formataddr

    from app.services import mime_service

    expediteur = formataddr(("Dupont, Hélène (jean.dupont at exemple.org) via Veilix", "a1@alias.veilix-tests.fr"))
    brut = mime_service.build_mime({"from": expediteur, "to": ADRESSE_REELLE, "subject": "s", "text": "t"})
    message = message_from_bytes(brut, policy=policy.default)
    [adresse] = message["From"].addresses
    assert adresse.addr_spec == "a1@alias.veilix-tests.fr"
    assert adresse.display_name.startswith("Dupont, Hélène")


def test_rebond_definitif_reconnu_avec_un_en_tete_renvoye_decode(client_stalwart, stalwart, alias, smtp, caplog):
    brut = message_brut(alias["alias_email"], expediteur='"Dupont, Hélène" <jean.dupont@exemple.org>', message_id="<rebond@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    origine = "Dupont, Hélène (jean.dupont at exemple.org) via Veilix <" + remise.message["Reply-To"] + ">"
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], origine, statut="5.1.1", message_id=remise.message["Message-ID"])
    with caplog.at_level("WARNING", logger="veilix.stalwart"):
        assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert "Avis de non-remise reçu (5.1.1, relais)" in caplog.text
    assert "sans en-têtes du message d'origine" not in caplog.text


@pytest.mark.parametrize("statut, action", [("5.6.0", "failed"), ("5.1.1", "failed"), ("2.0.0", "delivered")])
def test_faux_avis_a_notre_nom_recu_de_l_exterieur_ignore(client_stalwart, stalwart, alias, smtp, db, caplog, statut, action):
    brut = message_brut(alias["alias_email"], pieces=[PDF], message_id="<faux@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut)).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    copies = db.query(RelayCopy).count()
    db.rollback()
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut=statut, action=action, mta_rapporteur=AUTHSERV_ID, message_id=remise.message["Message-ID"])
    with caplog.at_level("WARNING", logger="veilix.smtp"):
        assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES, exterieur=True)).code == ACCEPTE
    assert "reçu de l'extérieur" in caplog.text
    assert stalwart.remises == []
    assert db.query(RelayCopy).count() == copies
    assert db.query(Alias).one().undelivered_count in (0, None)
