from datetime import datetime, timedelta, timezone

import pytest

from app.models.alias import Alias
from app.models.delivery import DestinationHealth
from tests.outils_stalwart import AUTHSERV_ID, RESULTATS_NEUTRES, avis_de_non_remise, creer_alias, livraison, livrer, message_brut
from tests.test_stalwart import ACCEPTE, DIFFERE, alias, client_stalwart, smtp, stalwart

__all__ = ["alias", "client_stalwart", "smtp", "stalwart"]

ZIP = ("archive.zip", b"PK\x03\x04" + bytes(64), "application/zip")


def _sante(db):
    db.expire_all()
    return db.query(DestinationHealth).one_or_none()


def _statut(db, alias):
    db.expire_all()
    return db.query(Alias).filter(Alias.id == alias["id"]).one().status


@pytest.fixture
def horloge(monkeypatch):
    from app.services import delivery_service

    etat = {"maintenant": datetime.now(timezone.utc).replace(tzinfo=None)}
    monkeypatch.setattr(delivery_service, "_now", lambda: etat["maintenant"])
    return etat


def _envoi_direct_refuse(smtp, stalwart, alias, numero, statut, rapporteur="mx.exemple.net"):
    brut = message_brut(alias["alias_email"], pieces=[ZIP], message_id=f"<direct-{numero}@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    remise = stalwart.remises[-1]
    assert remise.expediteur.startswith("direct+")
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut=statut, mta_rapporteur=rapporteur)
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE


@pytest.mark.parametrize("rapporteur", ["mx.exemple.net", AUTHSERV_ID])
def test_cinq_refus_de_contenu_etales_ne_suspendent_pas_une_destination_saine(client_stalwart, stalwart, alias, smtp, db, horloge, rapporteur):
    depart = horloge["maintenant"]
    _envoi_direct_refuse(smtp, stalwart, alias, 0, "5.7.0", rapporteur)
    for numero in range(20):
        assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id=f"<legitime-{numero}@exemple.org>"))).code == ACCEPTE
    horloge["maintenant"] = depart + timedelta(hours=73)
    for numero in range(1, 5):
        _envoi_direct_refuse(smtp, stalwart, alias, numero, "5.7.0", rapporteur)
    sante = _sante(db)
    assert sante is None or sante.state != "suspended"
    assert _statut(db, alias) == "active"


@pytest.mark.parametrize("statut", ["5.7.1", "5.6.0", "5.3.4", "5.7.26"])
def test_refus_de_contenu_par_la_messagerie_du_titulaire_ne_degrade_pas(client_stalwart, stalwart, alias, smtp, db, statut):
    _envoi_direct_refuse(smtp, stalwart, alias, 0, statut)
    sante = _sante(db)
    assert sante is None or sante.state == "healthy"
    db.expire_all()
    assert db.query(Alias).filter(Alias.id == alias["id"]).one().undelivered_count == 1


def test_echecs_isoles_espaces_de_plus_de_72_heures_ne_suspendent_pas(client_stalwart, stalwart, alias, smtp, db, horloge):
    depart = horloge["maintenant"]
    _envoi_direct_refuse(smtp, stalwart, alias, 0, "4.2.2")
    horloge["maintenant"] = depart + timedelta(hours=73)
    for numero in range(1, 5):
        _envoi_direct_refuse(smtp, stalwart, alias, numero, "4.2.2")
    sante = _sante(db)
    assert sante.state == "degraded" and sante.soft_failures == 4
    assert _statut(db, alias) == "active"


def test_echecs_continus_pendant_72_heures_suspendent_toujours(client_stalwart, stalwart, alias, smtp, db, horloge):
    depart = horloge["maintenant"]
    for numero in range(5):
        horloge["maintenant"] = depart + timedelta(hours=20 * numero)
        _envoi_direct_refuse(smtp, stalwart, alias, numero, "4.2.2")
    sante = _sante(db)
    assert sante.state == "suspended" and sante.reason == "soft_bounces"
    assert _statut(db, alias) == "pending"


def test_plafond_d_envoi_direct_d_un_alias_ne_bloque_pas_les_autres(client_stalwart, stalwart, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 30)
    attaquant = creer_alias(client_stalwart, stalwart, destination="mallory@hotmail.com")
    victime = creer_alias(client_stalwart, stalwart, destination="victime@outlook.fr")
    codes = [livrer(smtp, livraison(attaquant["alias_email"], message_brut(attaquant["alias_email"], message_id=f"<epuise-{numero}@exemple.org>"))).code for numero in range(8)]
    assert codes == [ACCEPTE] * 6 + [DIFFERE] * 2
    assert all(remise.expediteur.startswith("direct+") for remise in stalwart.remises)
    brut = message_brut(victime["alias_email"], message_id="<pour-la-victime@exemple.org>")
    assert livrer(smtp, livraison(victime["alias_email"], brut)).code == ACCEPTE


def test_tentatives_differees_ne_consomment_pas_le_plafond(client_stalwart, stalwart, smtp, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 10)
    alias_microsoft = creer_alias(client_stalwart, stalwart, destination="camille@outlook.fr")
    stalwart.pannes.extend([OSError("panne")] * 4)
    for numero in range(4):
        assert livrer(smtp, livraison(alias_microsoft["alias_email"], message_brut(alias_microsoft["alias_email"], message_id=f"<panne-{numero}@exemple.org>"))).code == DIFFERE
    assert livrer(smtp, livraison(alias_microsoft["alias_email"], message_brut(alias_microsoft["alias_email"], message_id="<apres@exemple.org>"))).code == ACCEPTE
    assert livrer(smtp, livraison(alias_microsoft["alias_email"], message_brut(alias_microsoft["alias_email"], message_id="<apres-2@exemple.org>"))).code == ACCEPTE


def _envoi_direct(origine, destinataire):
    from app.services import stalwart_service

    try:
        stalwart_service._deliver_direct(origine, destinataire, f"From: {origine}\r\nTo: {destinataire}\r\nSubject: s\r\n\r\nx\r\n".encode())
    except stalwart_service.SendError:
        return False
    return True


def test_courriels_du_service_gardent_une_part_du_plafond(stalwart, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 10)
    envois = [_envoi_direct(f"a{numero}@alias.veilix-tests.fr", f"t{numero}@outlook.fr") for numero in range(12)]
    assert envois.count(True) == 8
    service = f"Veilix <noreply@{config.SYSTEM_DOMAIN}>"
    assert [_envoi_direct(service, f"n{numero}@outlook.fr") for numero in range(3)] == [True, True, False]


def test_part_d_un_meme_alias_bornee(stalwart, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", 10)
    assert [_envoi_direct("Jean via Veilix <a1@alias.veilix-tests.fr>", f"t{numero}@outlook.fr") for numero in range(3)] == [True, True, False]
    assert _envoi_direct("a2@alias.veilix-tests.fr", "t@outlook.fr")


@pytest.mark.parametrize("plafond, attendus", [(0, [False]), (1, [True, False])])
def test_petits_plafonds_respectes(stalwart, monkeypatch, plafond, attendus):
    from app.core import config

    monkeypatch.setattr(config, "DIRECT_SEND_LIMIT_PER_HOUR", plafond)
    assert [_envoi_direct(f"a{numero}@alias.veilix-tests.fr", f"t{numero}@outlook.fr") for numero in range(len(attendus))] == attendus
