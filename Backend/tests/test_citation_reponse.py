import time

import pytest

from app.core import config
from app.services import action_service
from app.services.action_service import strip_links
from tests.outils_stalwart import ADRESSE_REELLE, RESULTATS_OK, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart, transferer

ALIAS = "a1b2c3d4e5f6@alias.veilix-tests.fr"


def _liens():
    off = f"{config.FRONTEND_URL}/action#t=off.12.-.e0.1797790176.{'a' * 32}"
    block = f"{config.FRONTEND_URL}/action#t=block.12.{'b' * 32}.e0.1797790176.{'c' * 32}"
    return block, off


def test_boutons_retires_d_une_citation_gmail_en_texte():
    block, off = _liens()
    cite = f"Merci\n\n> Bonjour\n>\n> Reçu par Veilix via {ALIAS} · Bloquer cet expéditeur\n> <{block}>\n> · Désactiver cet alias\n> <{off}>\n>\n"
    assert strip_links(cite) == f"Merci\n\n> Bonjour\n>\n> Reçu par Veilix via {ALIAS}\n>\n"


def test_boutons_retires_du_pied_de_page_en_texte():
    block, off = _liens()
    cite = f"Merci\n\n> --\n> Reçu par Veilix via {ALIAS}.\n> Bloquer cet expéditeur : {block}\n> Désactiver cet alias : {off}\n"
    assert strip_links(cite) == f"Merci\n\n> --\n> Reçu par Veilix via {ALIAS}.\n"


def test_boutons_retires_d_une_citation_html():
    block, off = _liens()
    cite = (
        f'<div>Merci</div><blockquote><p style="font-size:12px">Reçu par Veilix via <a href="mailto:{ALIAS}">{ALIAS}</a>'
        f' · <a href="{block}" target="_blank">Bloquer cet exp&eacute;diteur</a> &middot; <a href="{off}">Désactiver cet alias</a></p></blockquote>'
    )
    assert strip_links(cite) == f'<div>Merci</div><blockquote><p style="font-size:12px">Reçu par Veilix via <a href="mailto:{ALIAS}">{ALIAS}</a></p></blockquote>'


def test_bouton_reecrit_par_une_passerelle_retire():
    lien = "https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fveilix.fr%2Faction%23t%3Doff&data=05"
    assert strip_links(f"Merci\n> Reçu par Veilix via {ALIAS}.\n> Désactiver cet alias : {lien}\n") == f"Merci\n> Reçu par Veilix via {ALIAS}.\n"


@pytest.mark.parametrize("texte", [
    "Je vais bloquer cet expéditeur demain.",
    "Désactiver cet alias ? Non, je le garde.",
    "<b>Désactiver cet alias</b> plus tard",
])
def test_texte_libre_sans_lien_intact(texte):
    assert strip_links(texte) == texte


@pytest.mark.parametrize("piege", [
    " " * 1_000_000,
    "Bloquer cet expéditeur" + " " * 1_000_000,
    "<a" * 1_000_000,
    "·" * 1_000_000,
    "Désactiver cet alias :\n" + ">" * 1_000_000,
    "<a href=x>Bloquer cet expéditeur</a>" * 50_000,
])
def test_nettoyage_en_temps_borne(piege):
    debut = time.monotonic()
    strip_links(piege)
    assert time.monotonic() - debut < 3


def test_reponse_reelle_sans_boutons_avec_mention(client_stalwart, stalwart, alias, smtp):
    transferer(smtp, alias)
    recu = stalwart.remises[-1]
    adresse_de_reponse = recu.message["Reply-To"]
    texte_recu = "\n".join(f"> {ligne}" for ligne in recu.texte().splitlines())
    stalwart.vider()
    brut = message_brut(adresse_de_reponse, expediteur=ADRESSE_REELLE, sujet="Re: Facture", texte=f"Merci.\n\n{texte_recu}\n", html=None)
    resultats = RESULTATS_OK.replace("exemple.org", "example.com").replace("jean.dupont", "alice")
    assert livrer(smtp, livraison(adresse_de_reponse, brut, resultats=resultats)).code == ACCEPTE
    [reponse] = stalwart.envoyes_a("jean.dupont@exemple.org")
    texte = reponse.texte()
    assert "Merci." in texte
    assert f"Reçu par Veilix via {alias['alias_email']}" in texte
    assert "Bloquer cet expéditeur" not in texte and "Désactiver cet alias" not in texte
    assert "/action#t=" not in texte


COUPURES = ["<wbr>", "<wbr/>", "<WBR />", "\u200b", "&#8203;", "&shy;", "\u00ad"]


@pytest.mark.parametrize("coupure", COUPURES)
@pytest.mark.parametrize("nature, route", [("block", "a" * 32), ("off", None)])
def test_un_lien_coupe_par_la_messagerie_ne_laisse_aucun_morceau(coupure, nature, route):
    jeton = action_service.make_token(nature, 31, route)
    adresse = f"{config.FRONTEND_URL}/action#t={jeton}"
    visible = coupure.join(adresse[rang:rang + 30] for rang in range(0, len(adresse), 30))
    nettoye = strip_links(f'<p>Merci</p><blockquote>Bloquer cet expéditeur : <a href="{adresse}">{visible}</a></blockquote>')
    colle = nettoye.replace(coupure, "")
    assert jeton[-20:] not in colle
    assert jeton.split(".")[-2] not in colle
    assert "Merci" in nettoye


def test_les_coupures_restent_quand_aucun_lien_n_est_cite():
    texte = "<p>anticonstitu<wbr>tionnellement, co\u00adopération</p>"
    assert strip_links(texte) == texte
