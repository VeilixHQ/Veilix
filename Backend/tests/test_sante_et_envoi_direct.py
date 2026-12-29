from datetime import datetime, timedelta, timezone

import pytest

from app.models.alias import Alias
from app.models.delivery import DestinationHealth
from tests.conftest import inscrire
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
    assert codes == [ACCEPTE] * 3 + [DIFFERE] * 5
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


@pytest.mark.parametrize("comptes_differents", [False, True])
def test_quatre_alias_ne_saturent_pas_l_envoi_direct_des_autres(client_stalwart, stalwart, smtp, comptes_differents):
    cle = None if comptes_differents else inscrire(client_stalwart, plan="pro")
    attaquants = [creer_alias(client_stalwart, stalwart, destination=f"mallory{numero if comptes_differents else ''}@hotmail.com", cle=cle or inscrire(client_stalwart, plan="pro")) for numero in range(4)]
    victimes = [creer_alias(client_stalwart, stalwart, destination=f"victime{numero}@outlook.fr", cle=inscrire(client_stalwart, plan="pro")) for numero in range(3)]
    from app.services import stalwart_service

    for alias in attaquants:
        for numero in range(80):
            _envoi_direct(alias["alias_email"], alias["destination_email"] if "destination_email" in alias else "mallory@hotmail.com")
    assert not _envoi_direct(attaquants[0]["alias_email"], "mallory@hotmail.com")
    assert stalwart_service.config.DIRECT_SEND_LIMIT_PER_HOUR == 300
    for numero, victime in enumerate(victimes):
        for tour in range(3):
            brut = message_brut(victime["alias_email"], message_id=f"<victime-{numero}-{tour}@exemple.org>")
            assert livrer(smtp, livraison(victime["alias_email"], brut)).code == ACCEPTE


def test_un_catch_all_ou_des_reponses_ne_vident_pas_la_part_protegee(stalwart):
    assert sum(_envoi_direct(f"cree{numero}@alias.veilix-tests.fr", "mallory@hotmail.com") for numero in range(400)) == 60
    assert sum(_envoi_direct("un@alias.veilix-tests.fr", f"cible{numero}@hotmail.com") for numero in range(400)) == 31
    assert _envoi_direct("victime@alias.veilix-tests.fr", "victime@outlook.fr")


@pytest.mark.parametrize("statut", ["5.0.0", "5.5.4", "5.2.3", "4.7.650", "4.4.7", "5.1.7", "5.1.8", "4.3.2"])
def test_un_refus_qui_ne_vise_pas_la_boite_ne_degrade_rien(client_stalwart, stalwart, alias, smtp, db, statut):
    _envoi_direct_refuse(smtp, stalwart, alias, 0, statut)
    sante = _sante(db)
    assert sante is None or sante.state == "healthy"
    assert _statut(db, alias) == "active"


@pytest.mark.parametrize("statut, etat, attendu", [
    ("5.2.1", "degraded", "active"), ("5.2.2", "degraded", "active"), ("4.2.2", "degraded", "active"), ("4.1.1", "degraded", "active"),
    ("5.1.1", "suspended", "pending"), ("5.1.10", "suspended", "pending"),
    ("5.1.0", "degraded", "active"), ("5.1.5", "degraded", "active"), ("5.1.9", "degraded", "active"),
    ("5.1.2", "suspended", "pending"), ("5.1.3", "suspended", "pending"), ("5.1.4", "suspended", "pending"), ("5.1.6", "suspended", "pending"),
])
def test_un_refus_qui_vise_la_boite_est_compte(client_stalwart, stalwart, alias, smtp, db, statut, etat, attendu):
    _envoi_direct_refuse(smtp, stalwart, alias, 0, statut)
    assert (_sante(db).state, _statut(db, alias)) == (etat, attendu)


@pytest.mark.parametrize("action", ["delivered", "relayed"])
def test_une_remise_directe_remet_le_compteur_a_zero(client_stalwart, stalwart, alias, smtp, db, horloge, action):
    for numero in range(4):
        _envoi_direct_refuse(smtp, stalwart, alias, numero, "4.2.2")
    assert _sante(db).soft_failures == 4
    brut = message_brut(alias["alias_email"], pieces=[ZIP], message_id="<remis@exemple.org>")
    assert livrer(smtp, livraison(alias["alias_email"], brut, resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    remise = stalwart.remises[-1]
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut="2.0.0", action=action, mta_rapporteur=AUTHSERV_ID, message_id=remise.message["Message-ID"])
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    sante = _sante(db)
    assert (sante.state, sante.soft_failures) == ("healthy", 0)


def test_l_avis_de_remise_n_est_demande_en_direct_que_pour_une_boite_en_difficulte(client_stalwart, stalwart, alias, smtp, monkeypatch):
    from app.services import stalwart_service

    demandes = []
    reel = stalwart_service._deliver
    monkeypatch.setattr(stalwart_service, "_deliver", lambda *args, notify=False: demandes.append(notify) or reel(*args, notify=notify))
    _envoi_direct_refuse(smtp, stalwart, alias, 0, "4.2.2")
    _envoi_direct_refuse(smtp, stalwart, alias, 1, "4.2.2")
    assert demandes == [False, True]


def _transfert(smtp, stalwart, alias, numero, statut, action, rapporteur):
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"], message_id=f"<relais-{numero}@exemple.org>"))).code == ACCEPTE
    remise = stalwart.remises[-1]
    assert not remise.expediteur.startswith("direct+")
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut=statut, action=action, mta_rapporteur=rapporteur, message_id=remise.message["Message-ID"])
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE


def test_une_boite_qui_recoit_l_essentiel_n_est_pas_suspendue(client_stalwart, stalwart, alias, smtp, db, horloge, monkeypatch):
    from app.core import config

    monkeypatch.setattr(config, "FORWARD_LIMIT_PER_SENDER_HOUR", 60)
    depart = horloge["maintenant"]
    for tour in range(6):
        horloge["maintenant"] = depart + timedelta(hours=18.5 * tour)
        _transfert(smtp, stalwart, alias, f"{tour}-refus", "4.2.2", "failed", "relais.exemple.net")
        for numero in range(3):
            _transfert(smtp, stalwart, alias, f"{tour}-{numero}", "2.0.0", "relayed", AUTHSERV_ID)
    assert _sante(db).state == "degraded" and _statut(db, alias) == "active"


def test_une_boite_pleine_reste_suspendue_malgre_les_prises_en_charge(client_stalwart, stalwart, alias, smtp, db, horloge):
    depart = horloge["maintenant"]
    for tour in range(5):
        horloge["maintenant"] = depart + timedelta(hours=20 * tour)
        _transfert(smtp, stalwart, alias, f"{tour}-pris", "2.0.0", "relayed", AUTHSERV_ID)
        _transfert(smtp, stalwart, alias, f"{tour}-refus", "4.2.2", "failed", "relais.exemple.net")
    assert _sante(db).state == "suspended" and _statut(db, alias) == "pending"


def test_une_remise_confirmee_par_le_relais_remet_le_compteur_a_zero(client_stalwart, stalwart, alias, smtp, db):
    _transfert(smtp, stalwart, alias, "refus", "4.2.2", "failed", "relais.exemple.net")
    _transfert(smtp, stalwart, alias, "remis", "2.0.0", "delivered", "mx.exemple.net")
    assert _sante(db).state == "healthy"


def test_les_courriels_du_service_ne_prennent_que_leur_part_puis_passent_par_le_relais(stalwart):
    from datetime import datetime

    from app.services import email_service

    for numero in range(70):
        email_service.send_access_added(f"b{numero}@outlook.fr", datetime(2026, 12, 23), "export")
    directs = [remise.expediteur.startswith("direct+") for remise in stalwart.remises]
    assert directs == [True] * 60 + [False] * 10
    assert all(_envoi_direct(f"a{numero}@alias.veilix-tests.fr", f"t{numero}@outlook.fr") for numero in range(240))


def test_un_alias_inonde_laisse_passer_les_autres_alias_de_la_meme_boite(stalwart):
    assert [_envoi_direct("inonde@alias.veilix-tests.fr", "titulaire@outlook.fr") for _ in range(80)].count(True) == 31
    assert all(_envoi_direct("autre@alias.veilix-tests.fr", "titulaire@outlook.fr") for _ in range(20))


def test_des_etiquettes_d_une_meme_boite_ne_prennent_qu_une_part(stalwart):
    envoyes = sum(_envoi_direct(f"a{numero}-{tour % 3}@alias.veilix-tests.fr", f"Mallory+{numero}@outlook.fr") for numero in range(30) for tour in range(9))
    assert envoyes == 60
    assert not _envoi_direct("encore@alias.veilix-tests.fr", "mallory@outlook.fr")
    assert all(_envoi_direct(f"victime{numero}@alias.veilix-tests.fr", f"victime{numero}@outlook.fr") for numero in range(60))


@pytest.mark.parametrize("adresse, boite", [("Alice+Banque@Outlook.fr", "alice@outlook.fr"), ("alice@outlook.fr", "alice@outlook.fr"), ("+33600000000@outlook.fr", "+33600000000@outlook.fr"), ("a+b+c@hotmail.com", "a@hotmail.com")])
def test_boite_reconnue_malgre_son_etiquette(adresse, boite):
    from app.services import stalwart_service

    assert stalwart_service._mailbox(adresse) == boite


@pytest.mark.parametrize("rapporteur", [AUTHSERV_ID, "mx.exemple.net"])
def test_un_refus_sans_motif_precis_recu_par_le_relais_ne_suspend_pas(client_stalwart, stalwart, alias, smtp, db, rapporteur):
    assert livrer(smtp, livraison(alias["alias_email"], message_brut(alias["alias_email"]))).code == ACCEPTE
    remise = stalwart.remises[-1]
    avis = avis_de_non_remise(remise.expediteur, remise.destinataires[0], remise.message["From"], statut="5.1.0", mta_rapporteur=rapporteur, message_id=remise.message["Message-ID"])
    assert livrer(smtp, livraison(remise.expediteur, avis, enveloppe="", resultats=RESULTATS_NEUTRES)).code == ACCEPTE
    assert (_sante(db).state, _sante(db).reason, _statut(db, alias)) == ("degraded", None, "active")


def test_des_refus_sans_motif_precis_qui_durent_suspendent(client_stalwart, stalwart, alias, smtp, db, horloge):
    depart = horloge["maintenant"]
    for numero in range(5):
        horloge["maintenant"] = depart + timedelta(hours=18.5 * numero)
        _envoi_direct_refuse(smtp, stalwart, alias, numero, "5.1.0")
    assert (_sante(db).state, _sante(db).reason, _statut(db, alias)) == ("suspended", "soft_bounces", "pending")
