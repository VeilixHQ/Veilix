import pytest

from tests.outils_stalwart import AUTHSERV_ID, RESULTATS_NEUTRES, avis_de_non_remise, livraison, livrer
from tests.test_bascule_envoi import PDF, _avis, _copies, _non_remis, _transferer
from tests.test_stalwart import ACCEPTE, alias, client_stalwart, smtp, stalwart  # noqa: F401


def _avis_de_remise(remise, action="relayed", rapporteur=AUTHSERV_ID, enveloppe=None, destinataire=None):
    dsn = avis_de_non_remise(
        enveloppe or remise.expediteur,
        destinataire or remise.destinataires[0],
        remise.message["From"],
        statut="2.0.0",
        action=action,
        mta_rapporteur=rapporteur,
        message_id=remise.message["Message-ID"],
    )
    return livraison(enveloppe or remise.expediteur, dsn, enveloppe="", resultats=RESULTATS_NEUTRES)


def test_relais_demande_un_avis_de_remise(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.options_destinataire == ("NOTIFY=SUCCESS,DELAY,FAILURE",)
    assert remise.options_mail == ("RET=HDRS",)
    assert len(_copies(db)) == 1


def test_relais_sans_extension_dsn_envoye_sans_option(client_stalwart, stalwart, alias, smtp, db):
    stalwart.extensions.clear()
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.options_destinataire == () and remise.options_mail == ()


def test_envoi_direct_sans_avis_de_remise(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[("archive.7z", b"7z\xbc\xaf\x27\x1c" + bytes(64), "application/x-7z-compressed")]).code == ACCEPTE
    [remise] = stalwart.remises
    assert remise.expediteur.startswith("direct+")
    assert remise.options_destinataire == ()


@pytest.mark.parametrize("action,rapporteur", [("relayed", AUTHSERV_ID), ("delivered", AUTHSERV_ID), ("delivered", "mx.exemple.net")])
def test_copie_effacee_des_que_la_remise_est_acceptee(client_stalwart, stalwart, alias, smtp, db, action, rapporteur):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    assert len(_copies(db)) == 1
    assert livrer(smtp, _avis_de_remise(remise, action=action, rapporteur=rapporteur)).code == ACCEPTE
    assert _copies(db) == []
    assert stalwart.remises == []
    assert _avis(stalwart) == []
    assert _non_remis(db, alias) == 0


def test_avis_de_remise_avec_jeton_invalide_ignore(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    local, _, domaine = remise.expediteur.partition("@")
    faux_jeton = local[:-4] + ("0000" if not local.endswith("0000") else "1111")
    assert livrer(smtp, _avis_de_remise(remise, enveloppe=f"{faux_jeton}@{domaine}")).code == ACCEPTE
    assert len(_copies(db)) == 1


def test_avis_de_remise_pour_un_autre_destinataire_ignore(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _avis_de_remise(remise, destinataire="autre@example.com")).code == ACCEPTE
    assert len(_copies(db)) == 1


def test_avis_de_remise_retarde_ne_supprime_pas_la_copie(client_stalwart, stalwart, alias, smtp, db):
    assert _transferer(smtp, alias, pieces=[PDF]).code == ACCEPTE
    [remise] = stalwart.remises
    stalwart.vider()
    assert livrer(smtp, _avis_de_remise(remise, action="delayed")).code == ACCEPTE
    assert len(_copies(db)) == 1
